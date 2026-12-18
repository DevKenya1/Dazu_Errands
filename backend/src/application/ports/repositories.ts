import type { ActorRole, JobStatus, Role } from "../../domain/constants";
import type { Address, Job, JobEvent, PanicAlert, RunnerProfile, User } from "../../domain/entities";
import type { RunnerCandidate } from "../../domain/dispatch";
import type { Posting } from "../../domain/ledger";
import type { JobPatch } from "../../domain/jobStateMachine";

// Repository interfaces. The application layer only knows these; infrastructure implements them
// with Prisma (production) or in memory (fast tests).

export interface UserRepository {
  findById(id: string): Promise<User | null>;
  findByPhone(phone: string): Promise<User | null>;
  create(user: { id: string; role: Role; name: string; phone: string }): Promise<User>;
}

export interface RunnerRepository {
  getProfile(userId: string): Promise<RunnerProfile | null>;
  createProfile(userId: string): Promise<RunnerProfile>;
  setOnline(userId: string, isOnline: boolean): Promise<RunnerProfile>;
  setLocation(userId: string, lat: number, lng: number, at: Date): Promise<RunnerProfile>;
  /** Online runners with tier >= 1, as plain candidates for dispatch. */
  listDispatchCandidates(): Promise<RunnerCandidate[]>;
}

export interface NewAddress {
  id: string;
  lat: number;
  lng: number;
  landmark: string;
  receiverName?: string | null;
  receiverPhone?: string | null;
  ownerId?: string | null;
}

export interface AddressRepository {
  create(address: NewAddress): Promise<Address>;
}

export interface NewJob {
  id: string;
  customerId: string;
  errandType: Job["errandType"];
  description: string;
  pickupAddressId: string;
  dropoffAddressId: string;
  distanceKm: number;
  priceKes: number;
  platformFeeKes: number;
  declaredValueKes: number;
  receiverPin: string;
  paymentRef: string | null;
}

export interface NewJobEvent {
  jobId: string;
  action: string;
  fromStatus: JobStatus | null;
  toStatus: JobStatus;
  actorRole: ActorRole;
  actorId: string | null;
  metadata: Record<string, unknown>;
  at: Date;
}

export interface JobRepository {
  create(job: NewJob): Promise<Job>;
  findById(id: string): Promise<Job | null>;
  listForCustomer(customerId: string): Promise<Job[]>;
  listForRunner(runnerId: string): Promise<Job[]>;
  /** Jobs currently offered to this runner (waiting for them to accept). */
  listOfferedTo(runnerId: string): Promise<Job[]>;
  /** Jobs a runner is actively working on (ACCEPTED .. AT_DROPOFF). */
  listActiveForRunner(runnerId: string): Promise<Job[]>;
  /** Jobs that need dispatching: REQUESTED, or OFFERED (the offer may have expired). */
  listAwaitingRunner(): Promise<Job[]>;
  /** Optimistic update: applies the patch only if the job is still in `expectedStatus`. Returns false if not. */
  update(id: string, expectedStatus: JobStatus, patch: JobPatch): Promise<boolean>;
  addEvent(event: NewJobEvent): Promise<void>;
  listEvents(jobId: string): Promise<JobEvent[]>;
}

export interface LedgerRepository {
  add(postings: Posting[]): Promise<void>;
  forJob(jobId: string): Promise<Posting[]>;
}

export interface PanicRepository {
  create(alert: { id: string; userId: string; jobId: string | null; lat: number | null; lng: number | null; at: Date }): Promise<PanicAlert>;
}

export interface OtpRecord {
  phone: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
}

export interface OtpRepository {
  /** Replaces any existing code for this phone. */
  save(record: Omit<OtpRecord, "attempts">): Promise<void>;
  find(phone: string): Promise<OtpRecord | null>;
  incrementAttempts(phone: string): Promise<void>;
  delete(phone: string): Promise<void>;
}

export interface Repositories {
  users: UserRepository;
  runners: RunnerRepository;
  addresses: AddressRepository;
  jobs: JobRepository;
  ledger: LedgerRepository;
  panic: PanicRepository;
  otps: OtpRepository;
}

/** Runs a function with repositories that all share one database transaction (all or nothing). */
export interface UnitOfWork {
  run<T>(fn: (repos: Repositories) => Promise<T>): Promise<T>;
}
