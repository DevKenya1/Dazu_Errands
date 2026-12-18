// Domain constants. Plain TypeScript so the pure logic never needs a database.
// A unit test (domain.test.ts) checks these match the Prisma enums.

export const ROLES = ["CUSTOMER", "RUNNER", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export const ACTOR_ROLES = ["CUSTOMER", "RUNNER", "ADMIN", "SYSTEM"] as const;
export type ActorRole = (typeof ACTOR_ROLES)[number];

export const ERRAND_TYPES = ["PARCEL", "BUY_AND_DELIVER", "QUEUE_PAPERWORK", "PICKUP_POINT"] as const;
export type ErrandType = (typeof ERRAND_TYPES)[number];

export const VERIFICATION_TYPES = ["ID_CHECK", "SELFIE", "POLICE_CLEARANCE", "GUARANTOR"] as const;
export type VerificationType = (typeof VERIFICATION_TYPES)[number];

export const JOB_STATUSES = [
  "REQUESTED",
  "OFFERED",
  "ACCEPTED",
  "AT_PICKUP",
  "PICKED_UP",
  "IN_TRANSIT",
  "AT_DROPOFF",
  "DELIVERED",
  "COMPLETED",
  "CANCELLED",
  "DISPUTED",
  "FAILED_REASSIGN",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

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
