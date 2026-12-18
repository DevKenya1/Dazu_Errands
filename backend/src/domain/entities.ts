import type { ActorRole, ErrandType, JobStatus, Role } from "./constants";
import type { JobSnapshot } from "./jobStateMachine";

// Plain data shapes the rest of the app passes around. No database types, no framework types.
// Coordinates are plain numbers here (the database stores them as decimals).

export interface User {
  id: string;
  role: Role;
  name: string;
  phone: string;
  isActive: boolean;
}

export interface Address {
  id: string;
  lat: number;
  lng: number;
  landmark: string;
  receiverName: string | null;
  receiverPhone: string | null;
}

export interface RunnerProfile {
  userId: string;
  tier: number; // 0..3
  isOnline: boolean;
  lastLat: number | null;
  lastLng: number | null;
  lastLocationAt: Date | null;
}

export interface Job {
  id: string;
  customerId: string;
  runnerId: string | null;
  errandType: ErrandType;
  description: string;
  status: JobStatus;
  pickup: Address;
  dropoff: Address;
  distanceKm: number;
  priceKes: number;
  platformFeeKes: number;
  declaredValueKes: number;
  receiverPin: string;
  pinAttempts: number;
  offeredRunnerId: string | null;
  offerExpiresAt: Date | null;
  attemptedRunnerIds: string[];
  paymentRef: string | null;
  cancelReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface JobEvent {
  id: string;
  jobId: string;
  action: string;
  fromStatus: JobStatus | null;
  toStatus: JobStatus;
  actorRole: ActorRole;
  actorId: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

export interface PanicAlert {
  id: string;
  userId: string;
  jobId: string | null;
  lat: number | null;
  lng: number | null;
  status: string;
  createdAt: Date;
}

/** The slice of a Job the state machine needs. */
export function toSnapshot(job: Job): JobSnapshot {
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
