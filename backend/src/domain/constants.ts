// Domain constants and small shared types. Enums come from @dazu/shared (the innermost package).
import type { ActorRole, JobStatus } from "@dazu/shared";

export type { ActorRole, ErrandType, JobStatus, Role, VerificationType } from "@dazu/shared";
export { ACTOR_ROLES, ERRAND_TYPES, JOB_STATUSES, ROLES, VERIFICATION_TYPES } from "@dazu/shared";

export interface Actor {
  role: ActorRole;
  userId?: string;
}

export const SYSTEM_ACTOR: Actor = { role: "SYSTEM" };

export interface LatLng {
  lat: number;
  lng: number;
}

/** Goods worth at least this much (KES) may only be carried by tier 3 runners. */
export const HIGH_VALUE_THRESHOLD_KES = 10_000;

/** An offered runner has this long to accept before the job moves on. */
export const OFFER_TIMEOUT_MS = 3 * 60 * 1000;

/** Wrong receiver PINs allowed before delivery is locked (needs admin help). */
export const MAX_PIN_ATTEMPTS = 5;

/** Only runners within this distance of the pickup are offered a job. */
export const MAX_DISPATCH_RADIUS_KM = 10;

/** A runner whose last location is older than this is treated as not really there (phone off, app closed). */
export const MAX_LOCATION_AGE_MS = 10 * 60 * 1000;

/** Statuses in which a job is "live": a runner is working on it. */
export const ACTIVE_STATUSES: readonly JobStatus[] = ["ACCEPTED", "AT_PICKUP", "PICKED_UP", "IN_TRANSIT", "AT_DROPOFF"];
