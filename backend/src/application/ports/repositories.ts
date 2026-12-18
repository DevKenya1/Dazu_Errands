import type { ActorRole, JobStatus, Role } from "../../domain/constants";
import type { Address, Circle, Complaint, Job, JobEvent, JobPhoto, PaymentIntent, PanicAlert, Rating, RunnerProfile, StoredFile, TrackingLink, User, Verification } from "../../domain/entities";
import type { RunnerCandidate } from "../../domain/dispatch";
import type { Posting } from "../../domain/ledger";
import type { JobPatch } from "../../domain/jobStateMachine";

// Repository interfaces. The application layer only knows these; infrastructure implements them
// with Prisma (production) or in memory (fast tests).

export interface UserRepository {
  findById(id: string): Promise<User | null>;
  findByPhone(phone: string): Promise<User | null>;
  findByIds(ids: string[]): Promise<User[]>;
  create(user: { id: string; role: Role; name: string; phone: string }): Promise<User>;
}

export interface RunnerRepository {
  getProfile(userId: string): Promise<RunnerProfile | null>;
  getProfiles(userIds: string[]): Promise<RunnerProfile[]>;
  createProfile(userId: string): Promise<RunnerProfile>;
  setOnline(userId: string, isOnline: boolean): Promise<RunnerProfile>;
  setLocation(userId: string, lat: number, lng: number, at: Date): Promise<RunnerProfile>;
  /** Online runners with tier >= 1, as plain candidates for dispatch. */
  listDispatchCandidates(): Promise<RunnerCandidate[]>;
  setTier(userId: string, tier: number): Promise<RunnerProfile>;
  listAll(): Promise<RunnerProfile[]>;
}

export interface VerificationRepository {
  create(v: { id: string; runnerId: string; type: Verification["type"]; documentRef: string | null; details: Verification["details"] }): Promise<Verification>;
  findById(id: string): Promise<Verification | null>;
  listForRunner(runnerId: string): Promise<Verification[]>;
  listByStatus(status: Verification["status"][]): Promise<Verification[]>;
  review(id: string, patch: { status: "APPROVED" | "REJECTED"; notes: string | null; reviewedById: string; at: Date }): Promise<Verification>;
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
  contents: string | null;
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
  /** Admin views. `active` = not finished yet; `disputed`; `all` = most recent first (limited). */
  listForAdmin(scope: "active" | "disputed" | "all", limit: number): Promise<Job[]>;
  /** Optimistic update: applies the patch only if the job is still in `expectedStatus`. Returns false if not. */
  update(id: string, expectedStatus: JobStatus, patch: JobPatch): Promise<boolean>;
  setRefundPending(id: string, pending: boolean): Promise<void>;
  listRefundPending(): Promise<Job[]>;
  addEvent(event: NewJobEvent): Promise<void>;
  listEvents(jobId: string): Promise<JobEvent[]>;
}

export interface EarningEntry {
  jobId: string;
  amountKes: number;
  at: Date;
}

export interface LedgerRepository {
  /** What this runner has been paid (RELEASE entries credited to RUNNER_EARNINGS), newest first. */
  earningsFor(userId: string): Promise<EarningEntry[]>;
  add(postings: Posting[]): Promise<void>;
  forJob(jobId: string): Promise<Posting[]>;
}

export interface PanicRepository {
  create(alert: { id: string; userId: string; jobId: string | null; lat: number | null; lng: number | null; at: Date }): Promise<PanicAlert>;
  findById(id: string): Promise<PanicAlert | null>;
  /** Newest first. Without a filter, everything. */
  list(status?: PanicAlert["status"][]): Promise<PanicAlert[]>;
  update(id: string, patch: { status: PanicAlert["status"]; acknowledgedAt?: Date; resolvedAt?: Date }): Promise<PanicAlert>;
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

export interface PaymentIntentRepository {
  create(intent: { id: string; customerId: string; payload: unknown; amountKes: number; providerRef: string | null }): Promise<PaymentIntent>;
  findById(id: string): Promise<PaymentIntent | null>;
  /** Optimistic update: applies the patch only if the intent is still in `expected`. Returns false if not. */
  transition(id: string, expected: PaymentIntent["status"], patch: Partial<Pick<PaymentIntent, "status" | "jobId" | "failureReason">>): Promise<boolean>;
}

export interface TrackingLinkRepository {
  create(link: { token: string; jobId: string; expiresAt: Date }): Promise<TrackingLink>;
  findByToken(token: string): Promise<TrackingLink | null>;
  findActiveForJob(jobId: string, now: Date): Promise<TrackingLink | null>;
  revokeForJob(jobId: string, at: Date): Promise<void>;
}

export interface FileRepository {
  create(file: Omit<StoredFile, "createdAt">): Promise<StoredFile>;
  findById(id: string): Promise<StoredFile | null>;
}

export interface PhotoRepository {
  add(photo: { id: string; jobId: string; kind: JobPhoto["kind"]; fileId: string; uploadedById: string }): Promise<JobPhoto>;
  listForJobs(jobIds: string[]): Promise<JobPhoto[]>;
  /** Used to decide who may download a file that is attached to a job. */
  findByFileId(fileId: string): Promise<JobPhoto | null>;
}

export interface RatingRepository {
  create(r: { id: string; jobId: string; raterId: string; rateeId: string; stars: number; comment: string | null }): Promise<Rating>;
  findForJobs(jobIds: string[], raterId: string): Promise<Rating[]>;
}

export interface ComplaintRepository {
  create(c: { id: string; jobId: string; filedById: string; againstId: string | null; category: string; description: string }): Promise<Complaint>;
  findById(id: string): Promise<Complaint | null>;
  list(status?: Complaint["status"][]): Promise<Complaint[]>;
  resolve(id: string, patch: { status: Complaint["status"]; resolution: string | null; at: Date }): Promise<Complaint>;
}

export interface FavouriteRepository {
  add(customerId: string, runnerId: string): Promise<void>;
  remove(customerId: string, runnerId: string): Promise<void>;
  list(customerId: string): Promise<string[]>;
}

export interface CircleRepository {
  create(c: { id: string; name: string; ownerId: string }): Promise<Circle>;
  /** Circles the user owns or belongs to. */
  listForUser(userId: string): Promise<Circle[]>;
  findById(id: string): Promise<Circle | null>;
  addMember(m: { circleId: string; userId: string; relation: string | null }): Promise<void>;
  removeMember(circleId: string, userId: string): Promise<void>;
}

export interface Repositories {
  favourites: FavouriteRepository;
  circles: CircleRepository;
  verifications: VerificationRepository;
  payments: PaymentIntentRepository;
  tracking: TrackingLinkRepository;
  files: FileRepository;
  photos: PhotoRepository;
  ratings: RatingRepository;
  complaints: ComplaintRepository;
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
