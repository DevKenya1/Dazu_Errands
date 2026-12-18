import { ACTIVE_STATUSES, type Actor } from "../../domain/constants";
import type { JobStatus } from "../../domain/constants";
import type { AppDeps } from "../deps";
import { AppError, forbidden, notFound } from "../errors";

const LINK_LIFETIME_MS = 3 * 24 * 3600 * 1000;

export interface TrackingLinkInfo {
  token: string;
  expiresAt: Date;
}

/** Customer creates a read-only tracking link for one trusted contact (re-uses the live link if there is one). */
export class CreateTrackingLink {
  constructor(private deps: AppDeps) {}

  async execute({ actor, jobId }: { actor: Actor; jobId: string }): Promise<TrackingLinkInfo> {
    const { uow, clock, ids } = this.deps;
    return uow.run(async (r) => {
      const job = await r.jobs.findById(jobId);
      if (!job) throw notFound("Job");
      if (actor.role !== "CUSTOMER" || actor.userId !== job.customerId) throw forbidden("Only the customer can share this job");
      const now = clock.now();
      const existing = await r.tracking.findActiveForJob(jobId, now);
      if (existing) return { token: existing.token, expiresAt: existing.expiresAt };
      const link = await r.tracking.create({ token: ids.newId().replace(/-/g, ""), jobId, expiresAt: new Date(now.getTime() + LINK_LIFETIME_MS) });
      return { token: link.token, expiresAt: link.expiresAt };
    });
  }
}

export class RevokeTrackingLink {
  constructor(private deps: AppDeps) {}

  async execute({ actor, jobId }: { actor: Actor; jobId: string }): Promise<void> {
    await this.deps.uow.run(async (r) => {
      const job = await r.jobs.findById(jobId);
      if (!job) throw notFound("Job");
      if (actor.role !== "CUSTOMER" || actor.userId !== job.customerId) throw forbidden("Only the customer can stop sharing");
      await r.tracking.revokeForJob(jobId, this.deps.clock.now());
    });
  }
}

export interface PublicTracking {
  status: JobStatus;
  errandType: string;
  customerFirstName: string;
  pickupLandmark: string;
  dropoffLandmark: string;
  pickup: { lat: number; lng: number };
  dropoff: { lat: number; lng: number };
  runner: { firstName: string; tier: number } | null;
  runnerLocation: { lat: number; lng: number; at: Date } | null;
  timeline: { status: JobStatus; at: Date }[];
  updatedAt: Date;
}

/**
 * What someone with the link may see. Deliberately small: no phone numbers, no PIN, no price,
 * no runner surname, and the runner's position only while the job is under way.
 */
export class GetPublicTracking {
  constructor(private deps: AppDeps) {}

  async execute({ token }: { token: string }): Promise<PublicTracking> {
    const { uow, clock } = this.deps;
    return uow.run(async (r) => {
      const link = await r.tracking.findByToken(token);
      const now = clock.now();
      if (!link || link.revokedAt || link.expiresAt.getTime() < now.getTime()) {
        throw new AppError("NOT_FOUND", "LINK_INVALID", "This tracking link is not valid any more");
      }
      const job = await r.jobs.findById(link.jobId);
      if (!job) throw notFound("Job");
      const [customer] = await r.users.findByIds([job.customerId]);
      const runnerUser = job.runnerId ? (await r.users.findByIds([job.runnerId]))[0] : undefined;
      const profile = job.runnerId ? await r.runners.getProfile(job.runnerId) : null;
      const events = await r.jobs.listEvents(job.id);
      const live = ACTIVE_STATUSES.includes(job.status) && profile?.lastLat != null && profile.lastLng != null && profile.lastLocationAt;
      return {
        status: job.status,
        errandType: job.errandType,
        customerFirstName: customer?.name.split(" ")[0] ?? "Your contact",
        pickupLandmark: job.pickup.landmark,
        dropoffLandmark: job.dropoff.landmark,
        pickup: { lat: job.pickup.lat, lng: job.pickup.lng },
        dropoff: { lat: job.dropoff.lat, lng: job.dropoff.lng },
        runner: runnerUser ? { firstName: runnerUser.name.split(" ")[0], tier: profile?.tier ?? 0 } : null,
        runnerLocation: live ? { lat: profile!.lastLat!, lng: profile!.lastLng!, at: profile!.lastLocationAt! } : null,
        timeline: events.filter((e) => e.fromStatus !== e.toStatus).map((e) => ({ status: e.toStatus, at: e.createdAt })),
        updatedAt: job.updatedAt,
      };
    });
  }
}
