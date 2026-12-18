import { createHash, timingSafeEqual } from "node:crypto";
import {
  MAX_PIN_ATTEMPTS,
  OFFER_TIMEOUT_MS,
  type Actor,
  type ActorRole,
  type JobStatus,
} from "../domain/types";
import { canRunnerTakeJob } from "../domain/tiers";

/**
 * Job state machine. Pure TypeScript: no database, no clock, no randomness.
 * `transition()` takes a job snapshot + an action and returns either the changes to apply
 * and the JobEvent to write, or a typed error. jobService.ts persists the result.
 */

// ---------- Types ----------

export interface JobSnapshot {
  id: string;
  status: JobStatus;
  customerId: string;
  runnerId: string | null;
  declaredValueKes: number;
  receiverPin: string;
  pinAttempts: number;
  offeredRunnerId: string | null;
  offerExpiresAt: Date | null;
  attemptedRunnerIds: string[];
}

export type JobAction =
  | { type: "OFFER"; runnerId: string; runnerTier: number } // REQUESTED -> OFFERED
  | { type: "REASSIGN"; runnerId: string; runnerTier: number } // OFFERED -> OFFERED (timeout / next runner)
  | { type: "GIVE_UP" } // no eligible runner left
  | { type: "DECLINE" } // runner declines the offer
  | { type: "ACCEPT" }
  | { type: "ARRIVE_PICKUP" }
  | { type: "CONFIRM_PICKUP" }
  | { type: "START_TRANSIT" }
  | { type: "ARRIVE_DROPOFF" }
  | { type: "DELIVER"; pin: string }
  | { type: "COMPLETE" }
  | { type: "CANCEL"; reason?: string }
  | { type: "DISPUTE"; reason?: string }
  | { type: "RESOLVE_REFUND" } // admin upholds the dispute: customer refunded
  | { type: "RESOLVE_RELEASE" } // admin rejects the dispute: runner paid
  | { type: "RETRY_DISPATCH" }; // admin puts a FAILED_REASSIGN job back in the queue

export type JobActionType = JobAction["type"];

/** Changes to apply to the Job row. Only the keys present change. */
export interface JobPatch {
  status?: JobStatus;
  runnerId?: string | null;
  offeredRunnerId?: string | null;
  offerExpiresAt?: Date | null;
  attemptedRunnerIds?: string[];
  pinAttempts?: number;
  cancelReason?: string | null;
  deliveredAt?: Date;
  completedAt?: Date;
}

/** What jobService writes to the JobEvent audit table. */
export interface JobEventDraft {
  jobId: string;
  action: JobActionType | "PIN_REJECTED";
  fromStatus: JobStatus;
  toStatus: JobStatus;
  actorRole: ActorRole;
  actorId: string | null;
  metadata: Record<string, unknown>;
  at: Date;
}

export type TransitionErrorCode =
  | "ILLEGAL_TRANSITION" // action not allowed from this status
  | "ACTOR_NOT_ALLOWED" // wrong kind of actor for this action
  | "NOT_YOUR_JOB" // right kind of actor, but not the customer/runner on this job
  | "OFFER_EXPIRED"
  | "RUNNER_NOT_ELIGIBLE" // tier too low, or already tried for this job
  | "WRONG_PIN"
  | "PIN_LOCKED";

export type TransitionResult =
  | { ok: true; patch: JobPatch; event: JobEventDraft }
  | {
      ok: false;
      code: TransitionErrorCode;
      message: string;
      /** For WRONG_PIN: the attempt counter change and audit event the caller should still persist. */
      patch?: JobPatch;
      event?: JobEventDraft;
    };

// ---------- Transitions table ----------

interface Rule {
  to: JobStatus;
  actors: readonly ActorRole[];
}

const SYS = ["SYSTEM", "ADMIN"] as const;
const PARTIES = ["CUSTOMER", "RUNNER", "ADMIN"] as const;

/** The whole state machine in one table: status -> action -> { next status, who may do it }. */
export const TRANSITIONS: Record<JobStatus, Partial<Record<JobActionType, Rule>>> = {
  REQUESTED: {
    OFFER: { to: "OFFERED", actors: SYS },
    GIVE_UP: { to: "FAILED_REASSIGN", actors: SYS },
    CANCEL: { to: "CANCELLED", actors: ["CUSTOMER", "ADMIN"] },
  },
  OFFERED: {
    ACCEPT: { to: "ACCEPTED", actors: ["RUNNER"] },
    DECLINE: { to: "REQUESTED", actors: ["RUNNER"] },
    REASSIGN: { to: "OFFERED", actors: SYS },
    GIVE_UP: { to: "FAILED_REASSIGN", actors: SYS },
    CANCEL: { to: "CANCELLED", actors: ["CUSTOMER", "ADMIN"] },
  },
  ACCEPTED: {
    ARRIVE_PICKUP: { to: "AT_PICKUP", actors: ["RUNNER"] },
    CANCEL: { to: "CANCELLED", actors: ["CUSTOMER", "ADMIN"] },
    DISPUTE: { to: "DISPUTED", actors: PARTIES },
  },
  AT_PICKUP: {
    CONFIRM_PICKUP: { to: "PICKED_UP", actors: ["RUNNER"] },
    CANCEL: { to: "CANCELLED", actors: ["CUSTOMER", "ADMIN"] },
    DISPUTE: { to: "DISPUTED", actors: PARTIES },
  },
  PICKED_UP: {
    START_TRANSIT: { to: "IN_TRANSIT", actors: ["RUNNER"] },
    DISPUTE: { to: "DISPUTED", actors: PARTIES },
  },
  IN_TRANSIT: {
    ARRIVE_DROPOFF: { to: "AT_DROPOFF", actors: ["RUNNER"] },
    DISPUTE: { to: "DISPUTED", actors: PARTIES },
  },
  AT_DROPOFF: {
    DELIVER: { to: "DELIVERED", actors: ["RUNNER"] }, // also needs the correct receiver PIN
    DISPUTE: { to: "DISPUTED", actors: PARTIES },
  },
  DELIVERED: {
    COMPLETE: { to: "COMPLETED", actors: ["CUSTOMER", "SYSTEM", "ADMIN"] },
    DISPUTE: { to: "DISPUTED", actors: ["CUSTOMER", "ADMIN"] },
  },
  DISPUTED: {
    RESOLVE_REFUND: { to: "CANCELLED", actors: ["ADMIN"] },
    RESOLVE_RELEASE: { to: "COMPLETED", actors: ["ADMIN"] },
  },
  FAILED_REASSIGN: {
    RETRY_DISPATCH: { to: "REQUESTED", actors: ["ADMIN"] },
    CANCEL: { to: "CANCELLED", actors: ["CUSTOMER", "ADMIN"] },
  },
  COMPLETED: {},
  CANCELLED: {},
};

export function isTerminal(status: JobStatus): boolean {
  return Object.keys(TRANSITIONS[status]).length === 0;
}

export function allowedActions(status: JobStatus): JobActionType[] {
  return Object.keys(TRANSITIONS[status]) as JobActionType[];
}

// ---------- PIN ----------

export function generatePin(random: () => number = Math.random): string {
  return String(Math.floor(random() * 10_000)).padStart(4, "0");
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

/** Constant-time comparison of the receiver PIN. */
export function verifyPin(expected: string, supplied: string): boolean {
  if (!isValidPinFormat(expected) || !isValidPinFormat(supplied)) return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(supplied).digest();
  return timingSafeEqual(a, b);
}

// ---------- transition() ----------

const RUNNER_ACTIONS: ReadonlySet<JobActionType> = new Set([
  "ARRIVE_PICKUP",
  "CONFIRM_PICKUP",
  "START_TRANSIT",
  "ARRIVE_DROPOFF",
  "DELIVER",
]);

function fail(code: TransitionErrorCode, message: string): TransitionResult {
  return { ok: false, code, message };
}

export function transition(
  job: JobSnapshot,
  action: JobAction,
  actor: Actor,
  now: Date,
): TransitionResult {
  const rule = TRANSITIONS[job.status][action.type];
  if (!rule) {
    return fail("ILLEGAL_TRANSITION", `${action.type} is not allowed when job is ${job.status}`);
  }
  if (!rule.actors.includes(actor.role)) {
    return fail("ACTOR_NOT_ALLOWED", `${actor.role} cannot ${action.type} a job that is ${job.status}`);
  }

  // Customers and runners may only act on their own jobs (admins and the system act on any).
  if (actor.role === "RUNNER") {
    const mine =
      action.type === "ACCEPT" || action.type === "DECLINE"
        ? job.offeredRunnerId
        : job.runnerId;
    if (!actor.userId || actor.userId !== mine) return fail("NOT_YOUR_JOB", "This job is not assigned to you");
  }
  if (actor.role === "CUSTOMER" && (!actor.userId || actor.userId !== job.customerId)) {
    return fail("NOT_YOUR_JOB", "This job belongs to another customer");
  }

  const patch: JobPatch = { status: rule.to };
  const metadata: Record<string, unknown> = {};

  switch (action.type) {
    case "OFFER":
    case "REASSIGN": {
      if (job.attemptedRunnerIds.includes(action.runnerId)) {
        return fail("RUNNER_NOT_ELIGIBLE", "Runner has already been offered this job");
      }
      if (!canRunnerTakeJob(action.runnerTier, job.declaredValueKes)) {
        return fail("RUNNER_NOT_ELIGIBLE", `Tier ${action.runnerTier} runner cannot take this job`);
      }
      patch.offeredRunnerId = action.runnerId;
      patch.offerExpiresAt = new Date(now.getTime() + OFFER_TIMEOUT_MS);
      patch.attemptedRunnerIds = [...job.attemptedRunnerIds, action.runnerId];
      metadata.runnerId = action.runnerId;
      if (action.type === "REASSIGN") metadata.previousRunnerId = job.offeredRunnerId;
      break;
    }
    case "ACCEPT":
      if (job.offerExpiresAt && now.getTime() > job.offerExpiresAt.getTime()) {
        return fail("OFFER_EXPIRED", "The offer has expired");
      }
      patch.runnerId = job.offeredRunnerId;
      patch.offeredRunnerId = null;
      patch.offerExpiresAt = null;
      metadata.runnerId = job.offeredRunnerId;
      break;
    case "DECLINE":
    case "GIVE_UP":
      patch.offeredRunnerId = null;
      patch.offerExpiresAt = null;
      if (action.type === "DECLINE") metadata.runnerId = job.offeredRunnerId;
      break;
    case "DELIVER": {
      if (job.pinAttempts >= MAX_PIN_ATTEMPTS) {
        return fail("PIN_LOCKED", "Too many wrong PIN attempts; contact support");
      }
      if (!verifyPin(job.receiverPin, action.pin)) {
        const attempts = job.pinAttempts + 1;
        return {
          ok: false,
          code: "WRONG_PIN",
          message: `Wrong PIN (${MAX_PIN_ATTEMPTS - attempts} attempts left)`,
          patch: { pinAttempts: attempts },
          event: {
            jobId: job.id,
            action: "PIN_REJECTED",
            fromStatus: job.status,
            toStatus: job.status,
            actorRole: actor.role,
            actorId: actor.userId ?? null,
            metadata: { attempts },
            at: now,
          },
        };
      }
      patch.deliveredAt = now;
      break;
    }
    case "COMPLETE":
    case "RESOLVE_RELEASE":
      patch.completedAt = now;
      if (action.type === "RESOLVE_RELEASE") metadata.resolution = "released_to_runner";
      break;
    case "CANCEL":
      patch.cancelReason = action.reason ?? null;
      metadata.reason = action.reason ?? null;
      break;
    case "RESOLVE_REFUND":
      patch.cancelReason = "dispute upheld";
      metadata.resolution = "refunded_to_customer";
      break;
    case "DISPUTE":
      metadata.reason = action.reason ?? null;
      break;
    case "RETRY_DISPATCH":
      patch.attemptedRunnerIds = []; // start fresh: everyone is eligible again
      break;
    default:
      break;
  }

  return {
    ok: true,
    patch,
    event: {
      jobId: job.id,
      action: action.type,
      fromStatus: job.status,
      toStatus: rule.to,
      actorRole: actor.role,
      actorId: actor.userId ?? null,
      metadata,
      at: now,
    },
  };
}

/** Apply a patch to a snapshot (used by tests and the in-memory demo). */
export function applyPatch(job: JobSnapshot, patch: JobPatch): JobSnapshot {
  return {
    ...job,
    ...(patch.status !== undefined && { status: patch.status }),
    ...(patch.runnerId !== undefined && { runnerId: patch.runnerId }),
    ...(patch.offeredRunnerId !== undefined && { offeredRunnerId: patch.offeredRunnerId }),
    ...(patch.offerExpiresAt !== undefined && { offerExpiresAt: patch.offerExpiresAt }),
    ...(patch.attemptedRunnerIds !== undefined && { attemptedRunnerIds: patch.attemptedRunnerIds }),
    ...(patch.pinAttempts !== undefined && { pinAttempts: patch.pinAttempts }),
  };
}
