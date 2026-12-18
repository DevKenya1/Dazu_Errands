import { z } from "zod";

// Single source of truth for enums used by the API, the database schema and the UI.
// (backend/prisma/schema.prisma mirrors these; a backend test checks they stay in sync.)

export const ROLES = ["CUSTOMER", "RUNNER", "ADMIN"] as const;
export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

/** Who performed an action: a user role, or the system itself (timers, dispatch). */
export const ACTOR_ROLES = ["CUSTOMER", "RUNNER", "ADMIN", "SYSTEM"] as const;
export const ActorRoleSchema = z.enum(ACTOR_ROLES);
export type ActorRole = z.infer<typeof ActorRoleSchema>;

export const ERRAND_TYPES = ["PARCEL", "BUY_AND_DELIVER", "QUEUE_PAPERWORK", "PICKUP_POINT"] as const;
export const ErrandTypeSchema = z.enum(ERRAND_TYPES);
export type ErrandType = z.infer<typeof ErrandTypeSchema>;

export const VERIFICATION_TYPES = ["ID_CHECK", "SELFIE", "POLICE_CLEARANCE", "GUARANTOR"] as const;
export const VerificationTypeSchema = z.enum(VERIFICATION_TYPES);
export type VerificationType = z.infer<typeof VerificationTypeSchema>;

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
export const JobStatusSchema = z.enum(JOB_STATUSES);
export type JobStatus = z.infer<typeof JobStatusSchema>;

/** Steps the runner reports as they progress (each is one state-machine action). */
export const RUNNER_PROGRESS_ACTIONS = ["ARRIVE_PICKUP", "CONFIRM_PICKUP", "START_TRANSIT", "ARRIVE_DROPOFF"] as const;
export const RunnerProgressActionSchema = z.enum(RUNNER_PROGRESS_ACTIONS);
export type RunnerProgressAction = z.infer<typeof RunnerProgressActionSchema>;

export const DISPUTE_OUTCOMES = ["REFUND", "RELEASE"] as const;
export const DisputeOutcomeSchema = z.enum(DISPUTE_OUTCOMES);
export type DisputeOutcome = z.infer<typeof DisputeOutcomeSchema>;
