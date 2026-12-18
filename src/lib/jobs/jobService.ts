import type { Prisma, PrismaClient } from "@prisma/client";
import { SYSTEM_ACTOR, type Actor, type ErrandType } from "../domain/types";
import { holdPayment, refundPayment, releasePayment } from "../ledger/ledgerService";
import { escrowBalance } from "../ledger/ledger";
import { planDispatch, type RunnerCandidate } from "./dispatch";
import {
  generatePin,
  transition,
  type JobAction,
  type JobEventDraft,
  type JobPatch,
  type JobSnapshot,
  type TransitionResult,
} from "./stateMachine";
import { quoteErrand } from "../pricing";

/** Database glue around the pure state machine. Every change goes through applyAction(). */

const toNum = (d: { toString(): string } | null | undefined) => (d == null ? null : Number(d.toString()));

function toSnapshot(job: Prisma.JobGetPayload<object>): JobSnapshot {
  return {
    id: job.id,
    status: job.status,
    customerId: job.customerId,
    runnerId: job.runnerId,
    declaredValueKes: job.declaredValueKes,
    receiverPin: job.receiverPin,
    pinAttempts: job.pinAttempts,
    offeredRunnerId: job.offeredRunnerId,
    offerExpiresAt: job.offerExpiresAt,
    attemptedRunnerIds: job.attemptedRunnerIds,
  };
}

function eventData(e: JobEventDraft): Prisma.JobEventUncheckedCreateInput {
  return {
    jobId: e.jobId,
    action: e.action,
    fromStatus: e.fromStatus,
    toStatus: e.toStatus,
    actorRole: e.actorRole,
    actorId: e.actorId,
    metadata: e.metadata as Prisma.InputJsonValue,
    createdAt: e.at,
  };
}

export interface CreateJobInput {
  customerId: string;
  errandType: ErrandType;
  description: string;
  pickupAddressId: string;
  dropoffAddressId: string;
  declaredValueKes?: number;
  zoneId?: string;
}

/** Create a REQUESTED job, price it, and hold the customer's payment (all in one transaction). */
export async function createJob(prisma: PrismaClient, input: CreateJobInput, now = new Date()) {
  return prisma.$transaction(async (tx) => {
    const [pickup, dropoff] = await Promise.all([
      tx.address.findUniqueOrThrow({ where: { id: input.pickupAddressId } }),
      tx.address.findUniqueOrThrow({ where: { id: input.dropoffAddressId } }),
    ]);
    const quote = quoteErrand(
      input.errandType,
      { lat: Number(pickup.lat), lng: Number(pickup.lng) },
      { lat: Number(dropoff.lat), lng: Number(dropoff.lng) },
    );
    const job = await tx.job.create({
      data: {
        customerId: input.customerId,
        errandType: input.errandType,
        description: input.description,
        pickupAddressId: input.pickupAddressId,
        dropoffAddressId: input.dropoffAddressId,
        zoneId: input.zoneId,
        declaredValueKes: input.declaredValueKes ?? 0,
        distanceKm: quote.distanceKm,
        priceKes: quote.priceKes,
        platformFeeKes: quote.platformFeeKes,
        receiverPin: generatePin(),
      },
    });
    await tx.jobEvent.create({
      data: {
        jobId: job.id,
        action: "CREATE",
        toStatus: "REQUESTED",
        actorRole: "CUSTOMER",
        actorId: input.customerId,
        metadata: { priceKes: quote.priceKes },
        createdAt: now,
      },
    });
    await holdPayment(tx, job.id);
    return job;
  });
}

/**
 * Apply an action to a job: run the state machine, save the new state, write the JobEvent,
 * and move money when the job completes or is cancelled. All-or-nothing.
 */
export async function applyAction(
  prisma: PrismaClient,
  jobId: string,
  action: JobAction,
  actor: Actor,
  now = new Date(),
): Promise<TransitionResult> {
  return prisma.$transaction(async (tx) => {
    const job = await tx.job.findUniqueOrThrow({ where: { id: jobId } });
    const result = transition(toSnapshot(job), action, actor, now);

    if (!result.ok) {
      // A wrong PIN is not a transition, but we still count it and log it.
      if (result.patch && result.event) {
        await tx.job.update({ where: { id: jobId }, data: result.patch as Prisma.JobUpdateInput });
        await tx.jobEvent.create({ data: eventData(result.event) });
      }
      return result;
    }

    // Optimistic lock: only update if nobody changed the status since we read it.
    const updated = await tx.job.updateMany({
      where: { id: jobId, status: job.status },
      data: result.patch as Prisma.JobUpdateManyMutationInput,
    });
    if (updated.count !== 1) throw new Error(`Job ${jobId} changed concurrently; retry`);
    await tx.jobEvent.create({ data: eventData(result.event) });

    const to = result.event.toStatus;
    if (to === "COMPLETED") await releasePayment(tx, jobId);
    if (to === "CANCELLED") {
      const held = escrowBalance(await tx.ledgerEntry.findMany({ where: { jobId, account: "ESCROW" } }));
      if (held > 0) await refundPayment(tx, jobId);
    }
    return result;
  });
}

async function loadCandidates(prisma: PrismaClient): Promise<RunnerCandidate[]> {
  const profiles = await prisma.runnerProfile.findMany({ where: { isOnline: true, tier: { gte: 1 } } });
  return profiles.map((p) => ({
    userId: p.userId,
    tier: p.tier,
    isOnline: p.isOnline,
    lat: toNum(p.lastLat),
    lng: toNum(p.lastLng),
  }));
}

/**
 * Advance dispatch for one job: offer a REQUESTED job to the nearest eligible runner,
 * or, if the current offer has timed out, move it to the next nearest (or FAILED_REASSIGN).
 * Call this when a job is created and on a timer (e.g. every 30 seconds).
 * Returns null if there was nothing to do.
 */
export async function dispatchJob(prisma: PrismaClient, jobId: string, now = new Date()) {
  const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, include: { pickupAddress: true } });
  const pickup = { lat: Number(job.pickupAddress.lat), lng: Number(job.pickupAddress.lng) };
  const action = planDispatch(toSnapshot(job), pickup, await loadCandidates(prisma), now);
  if (!action) return null;
  return applyAction(prisma, jobId, action, SYSTEM_ACTOR, now);
}

/** Run dispatch over every job that is waiting for a runner or has an offer that may have expired. */
export async function dispatchPending(prisma: PrismaClient, now = new Date()) {
  const jobs = await prisma.job.findMany({ where: { status: { in: ["REQUESTED", "OFFERED"] } }, select: { id: true } });
  for (const j of jobs) await dispatchJob(prisma, j.id, now);
}

export type { JobPatch };
