import type { ActorRole, ErrandType, JobStatus, Role, VerificationType } from "./constants";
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
  contents: string | null;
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
  /** The ledger refund is done, but telling the payment provider failed; a worker retries. */
  refundPending: boolean;
  cancelReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PaymentIntentStatus = "PENDING" | "SUCCEEDED" | "FAILED";

/** A checkout in progress. The job is created only when the payment succeeds. */
export interface PaymentIntent {
  id: string;
  customerId: string;
  /** The errand requested (validated request body). */
  payload: unknown;
  amountKes: number;
  status: PaymentIntentStatus;
  providerRef: string | null;
  jobId: string | null;
  failureReason: string | null;
  createdAt: Date;
}

export interface TrackingLink {
  token: string;
  jobId: string;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface StoredFile {
  id: string;
  ownerId: string;
  purpose: string;
  mime: string;
  sizeBytes: number;
  path: string;
  createdAt: Date;
}

export interface JobPhoto {
  id: string;
  jobId: string;
  kind: "PICKUP" | "DROPOFF";
  fileId: string;
  uploadedById: string;
  createdAt: Date;
}

export interface Rating {
  id: string;
  jobId: string;
  raterId: string;
  rateeId: string;
  stars: number;
  comment: string | null;
  createdAt: Date;
}

export interface Complaint {
  id: string;
  jobId: string;
  filedById: string;
  againstId: string | null;
  category: string;
  description: string;
  status: "OPEN" | "INVESTIGATING" | "RESOLVED" | "REJECTED";
  resolution: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
}

export interface Verification {
  id: string;
  runnerId: string;
  type: VerificationType;
  status: "PENDING" | "APPROVED" | "REJECTED";
  documentRef: string | null;
  details: { name: string; phone: string; relationship: string } | null;
  notes: string | null;
  reviewedById: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
}

export interface CircleMember {
  userId: string;
  name: string;
  phone: string;
  relation: string | null;
}

export interface Circle {
  id: string;
  name: string;
  ownerId: string;
  members: CircleMember[];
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
  status: "ACTIVE" | "ACKNOWLEDGED" | "RESOLVED" | "FALSE_ALARM";
  createdAt: Date;
  acknowledgedAt: Date | null;
  resolvedAt: Date | null;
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
