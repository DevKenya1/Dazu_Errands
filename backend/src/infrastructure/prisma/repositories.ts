import type { Prisma, PrismaClient } from "@prisma/client";
import type {
  AddressRepository,
  CircleRepository,
  ComplaintRepository,
  FavouriteRepository,
  FileRepository,
  JobRepository,
  LedgerRepository,
  NewJob,
  NewJobEvent,
  OtpRepository,
  PanicRepository,
  PaymentIntentRepository,
  PhotoRepository,
  RatingRepository,
  Repositories,
  RunnerRepository,
  TrackingLinkRepository,
  UnitOfWork,
  VerificationRepository,
  UserRepository,
} from "../../application/ports/repositories";
import type { Address, Circle, Complaint, Job, JobEvent, JobPhoto, PaymentIntent, PanicAlert, Rating, RunnerProfile, StoredFile, TrackingLink, User, Verification } from "../../domain/entities";
import type { RunnerCandidate } from "../../domain/dispatch";
import type { JobPatch } from "../../domain/jobStateMachine";
import type { Posting } from "../../domain/ledger";

// Prisma implementations of the repository interfaces. This is the only place that knows about the database.
// Decimals (lat/lng/km) are converted to plain numbers at this boundary.

type Db = PrismaClient | Prisma.TransactionClient;

const num = (d: { toString(): string }) => Number(d.toString());
const numOrNull = (d: { toString(): string } | null) => (d == null ? null : Number(d.toString()));

const toUser = (u: Prisma.UserGetPayload<object>): User => ({
  id: u.id,
  role: u.role,
  name: u.name,
  phone: u.phone,
  isActive: u.isActive,
});

const toAddress = (a: Prisma.AddressGetPayload<object>): Address => ({
  id: a.id,
  lat: num(a.lat),
  lng: num(a.lng),
  landmark: a.landmark,
  receiverName: a.receiverName,
  receiverPhone: a.receiverPhone,
});

const toProfile = (p: Prisma.RunnerProfileGetPayload<object>): RunnerProfile => ({
  userId: p.userId,
  tier: p.tier,
  isOnline: p.isOnline,
  lastLat: numOrNull(p.lastLat),
  lastLng: numOrNull(p.lastLng),
  lastLocationAt: p.lastLocationAt,
});

const withAddresses = { pickupAddress: true, dropoffAddress: true } as const;
type JobRow = Prisma.JobGetPayload<{ include: typeof withAddresses }>;

const toJob = (j: JobRow): Job => ({
  id: j.id,
  customerId: j.customerId,
  runnerId: j.runnerId,
  errandType: j.errandType,
  description: j.description,
  contents: j.contents,
  status: j.status,
  pickup: toAddress(j.pickupAddress),
  dropoff: toAddress(j.dropoffAddress),
  distanceKm: num(j.distanceKm),
  priceKes: j.priceKes,
  platformFeeKes: j.platformFeeKes,
  declaredValueKes: j.declaredValueKes,
  receiverPin: j.receiverPin,
  pinAttempts: j.pinAttempts,
  offeredRunnerId: j.offeredRunnerId,
  offerExpiresAt: j.offerExpiresAt,
  attemptedRunnerIds: j.attemptedRunnerIds,
  paymentRef: j.paymentRef,
  refundPending: j.refundPending,
  cancelReason: j.cancelReason,
  createdAt: j.createdAt,
  updatedAt: j.updatedAt,
});

class PrismaUsers implements UserRepository {
  constructor(private db: Db) {}
  async findById(id: string) {
    const u = await this.db.user.findUnique({ where: { id } });
    return u && toUser(u);
  }
  async findByPhone(phone: string) {
    const u = await this.db.user.findUnique({ where: { phone } });
    return u && toUser(u);
  }
  async findByIds(ids: string[]) {
    return (await this.db.user.findMany({ where: { id: { in: ids } } })).map(toUser);
  }
  async create(user: { id: string; role: User["role"]; name: string; phone: string }) {
    return toUser(await this.db.user.create({ data: user }));
  }
}

class PrismaRunners implements RunnerRepository {
  constructor(private db: Db) {}
  async getProfile(userId: string) {
    const p = await this.db.runnerProfile.findUnique({ where: { userId } });
    return p && toProfile(p);
  }
  async getProfiles(userIds: string[]) {
    return (await this.db.runnerProfile.findMany({ where: { userId: { in: userIds } } })).map(toProfile);
  }
  async createProfile(userId: string) {
    return toProfile(await this.db.runnerProfile.create({ data: { userId } }));
  }
  async setOnline(userId: string, isOnline: boolean) {
    return toProfile(await this.db.runnerProfile.update({ where: { userId }, data: { isOnline } }));
  }
  async setLocation(userId: string, lat: number, lng: number, at: Date) {
    return toProfile(
      await this.db.runnerProfile.update({ where: { userId }, data: { lastLat: lat, lastLng: lng, lastLocationAt: at } }),
    );
  }
  async setTier(userId: string, tier: number) {
    return toProfile(await this.db.runnerProfile.update({ where: { userId }, data: { tier } }));
  }
  async listAll() {
    return (await this.db.runnerProfile.findMany({ orderBy: { createdAt: "asc" } })).map(toProfile);
  }
  async listDispatchCandidates(): Promise<RunnerCandidate[]> {
    const rows = await this.db.runnerProfile.findMany({ where: { isOnline: true, tier: { gte: 1 } } });
    return rows.map((p) => ({ userId: p.userId, tier: p.tier, isOnline: p.isOnline, lat: numOrNull(p.lastLat), lng: numOrNull(p.lastLng), lastLocationAt: p.lastLocationAt }));
  }
}

class PrismaAddresses implements AddressRepository {
  constructor(private db: Db) {}
  async create(a: Parameters<AddressRepository["create"]>[0]) {
    return toAddress(await this.db.address.create({ data: a }));
  }
}

class PrismaJobs implements JobRepository {
  constructor(private db: Db) {}

  async create(job: NewJob) {
    const row = await this.db.job.create({ data: job, include: withAddresses });
    return toJob(row);
  }
  async findById(id: string) {
    const row = await this.db.job.findUnique({ where: { id }, include: withAddresses });
    return row && toJob(row);
  }
  private async list(where: Prisma.JobWhereInput) {
    const rows = await this.db.job.findMany({ where, include: withAddresses, orderBy: { createdAt: "desc" } });
    return rows.map(toJob);
  }
  listForCustomer(customerId: string) {
    return this.list({ customerId });
  }
  listForRunner(runnerId: string) {
    return this.list({ runnerId });
  }
  listOfferedTo(runnerId: string) {
    return this.list({ offeredRunnerId: runnerId, status: "OFFERED" });
  }
  listActiveForRunner(runnerId: string) {
    return this.list({ runnerId, status: { in: ["ACCEPTED", "AT_PICKUP", "PICKED_UP", "IN_TRANSIT", "AT_DROPOFF"] } });
  }
  listAwaitingRunner() {
    return this.list({ status: { in: ["REQUESTED", "OFFERED"] } });
  }
  async listForAdmin(scope: "active" | "disputed" | "all", limit: number) {
    const where: Prisma.JobWhereInput =
      scope === "active" ? { status: { notIn: ["COMPLETED", "CANCELLED"] } } : scope === "disputed" ? { status: "DISPUTED" } : {};
    const rows = await this.db.job.findMany({ where, include: withAddresses, orderBy: { createdAt: "desc" }, take: limit });
    return rows.map(toJob);
  }
  async update(id: string, expectedStatus: Job["status"], patch: JobPatch) {
    const res = await this.db.job.updateMany({ where: { id, status: expectedStatus }, data: patch });
    return res.count === 1;
  }
  async setRefundPending(id: string, pending: boolean) {
    await this.db.job.update({ where: { id }, data: { refundPending: pending } });
  }
  listRefundPending() {
    return this.list({ refundPending: true });
  }
  async addEvent(e: NewJobEvent) {
    await this.db.jobEvent.create({
      data: {
        jobId: e.jobId,
        action: e.action,
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        actorRole: e.actorRole,
        actorId: e.actorId,
        metadata: e.metadata as Prisma.InputJsonValue,
        createdAt: e.at,
      },
    });
  }
  async listEvents(jobId: string): Promise<JobEvent[]> {
    const rows = await this.db.jobEvent.findMany({ where: { jobId }, orderBy: { createdAt: "asc" } });
    return rows.map((r) => ({ ...r, metadata: (r.metadata ?? {}) as Record<string, unknown> }));
  }
}

class PrismaLedger implements LedgerRepository {
  constructor(private db: Db) {}
  async earningsFor(userId: string) {
    const rows = await this.db.ledgerEntry.findMany({ where: { userId, account: "RUNNER_EARNINGS", kind: "RELEASE" }, orderBy: { createdAt: "desc" } });
    return rows.map((r) => ({ jobId: r.jobId, amountKes: r.amountKes, at: r.createdAt }));
  }
  async add(postings: Posting[]) {
    await this.db.ledgerEntry.createMany({ data: postings });
  }
  async forJob(jobId: string): Promise<Posting[]> {
    const rows = await this.db.ledgerEntry.findMany({ where: { jobId }, orderBy: { createdAt: "asc" } });
    return rows.map((r) => ({
      transactionId: r.transactionId,
      kind: r.kind,
      jobId: r.jobId,
      account: r.account,
      direction: r.direction,
      amountKes: r.amountKes,
      userId: r.userId,
    }));
  }
}

class PrismaPanic implements PanicRepository {
  constructor(private db: Db) {}
  private map(r: Prisma.PanicAlertGetPayload<object>): PanicAlert {
    return { id: r.id, userId: r.userId, jobId: r.jobId, lat: numOrNull(r.lat), lng: numOrNull(r.lng), status: r.status, createdAt: r.createdAt, acknowledgedAt: r.acknowledgedAt, resolvedAt: r.resolvedAt };
  }
  async create(a: { id: string; userId: string; jobId: string | null; lat: number | null; lng: number | null; at: Date }): Promise<PanicAlert> {
    return this.map(await this.db.panicAlert.create({ data: { id: a.id, userId: a.userId, jobId: a.jobId, lat: a.lat, lng: a.lng, createdAt: a.at } }));
  }
  async findById(id: string) {
    const r = await this.db.panicAlert.findUnique({ where: { id } });
    return r && this.map(r);
  }
  async list(status?: PanicAlert["status"][]) {
    return (await this.db.panicAlert.findMany({ where: status ? { status: { in: status } } : {}, orderBy: { createdAt: "desc" }, take: 100 })).map((r) => this.map(r));
  }
  async update(id: string, patch: { status: PanicAlert["status"]; acknowledgedAt?: Date; resolvedAt?: Date }) {
    return this.map(await this.db.panicAlert.update({ where: { id }, data: patch }));
  }
}

class PrismaOtps implements OtpRepository {
  constructor(private db: Db) {}
  async save(rec: { phone: string; codeHash: string; expiresAt: Date }) {
    await this.db.otpCode.upsert({
      where: { phone: rec.phone },
      update: { codeHash: rec.codeHash, expiresAt: rec.expiresAt, attempts: 0 },
      create: rec,
    });
  }
  async find(phone: string) {
    const r = await this.db.otpCode.findUnique({ where: { phone } });
    return r && { phone: r.phone, codeHash: r.codeHash, expiresAt: r.expiresAt, attempts: r.attempts };
  }
  async incrementAttempts(phone: string) {
    await this.db.otpCode.update({ where: { phone }, data: { attempts: { increment: 1 } } });
  }
  async delete(phone: string) {
    await this.db.otpCode.deleteMany({ where: { phone } });
  }
}

class PrismaVerifications implements VerificationRepository {
  constructor(private db: Db) {}
  private map(v: Prisma.VerificationGetPayload<object>): Verification {
    return { ...v, details: (v.details ?? null) as Verification["details"] };
  }
  async create(v: { id: string; runnerId: string; type: Verification["type"]; documentRef: string | null; details: Verification["details"] }) {
    return this.map(await this.db.verification.create({ data: { ...v, details: v.details ?? undefined } }));
  }
  async findById(id: string) {
    const v = await this.db.verification.findUnique({ where: { id } });
    return v && this.map(v);
  }
  async listForRunner(runnerId: string) {
    return (await this.db.verification.findMany({ where: { runnerId }, orderBy: { createdAt: "asc" } })).map((v) => this.map(v));
  }
  async listByStatus(status: Verification["status"][]) {
    return (await this.db.verification.findMany({ where: { status: { in: status } }, orderBy: { createdAt: "asc" } })).map((v) => this.map(v));
  }
  async review(id: string, p: { status: "APPROVED" | "REJECTED"; notes: string | null; reviewedById: string; at: Date }) {
    return this.map(await this.db.verification.update({ where: { id }, data: { status: p.status, notes: p.notes, reviewedById: p.reviewedById, reviewedAt: p.at } }));
  }
}

class PrismaPayments implements PaymentIntentRepository {
  constructor(private db: Db) {}
  private map(r: Prisma.PaymentIntentGetPayload<object>): PaymentIntent {
    return { id: r.id, customerId: r.customerId, payload: r.payload, amountKes: r.amountKes, status: r.status, providerRef: r.providerRef, jobId: r.jobId, failureReason: r.failureReason, createdAt: r.createdAt };
  }
  async create(i: { id: string; customerId: string; payload: unknown; amountKes: number; providerRef: string | null }) {
    return this.map(await this.db.paymentIntent.create({ data: { ...i, payload: i.payload as Prisma.InputJsonValue } }));
  }
  async findById(id: string) {
    const r = await this.db.paymentIntent.findUnique({ where: { id } });
    return r && this.map(r);
  }
  async transition(id: string, expected: PaymentIntent["status"], patch: Partial<Pick<PaymentIntent, "status" | "jobId" | "failureReason">>) {
    return (await this.db.paymentIntent.updateMany({ where: { id, status: expected }, data: patch })).count === 1;
  }
}

class PrismaTracking implements TrackingLinkRepository {
  constructor(private db: Db) {}
  create(l: { token: string; jobId: string; expiresAt: Date }): Promise<TrackingLink> {
    return this.db.trackingLink.create({ data: l });
  }
  findByToken(token: string) {
    return this.db.trackingLink.findUnique({ where: { token } });
  }
  findActiveForJob(jobId: string, now: Date) {
    return this.db.trackingLink.findFirst({ where: { jobId, revokedAt: null, expiresAt: { gt: now } }, orderBy: { createdAt: "desc" } });
  }
  async revokeForJob(jobId: string, at: Date) {
    await this.db.trackingLink.updateMany({ where: { jobId, revokedAt: null }, data: { revokedAt: at } });
  }
}

class PrismaFiles implements FileRepository {
  constructor(private db: Db) {}
  create(f: Omit<StoredFile, "createdAt">) {
    return this.db.storedFile.create({ data: f });
  }
  findById(id: string) {
    return this.db.storedFile.findUnique({ where: { id } });
  }
}

class PrismaPhotos implements PhotoRepository {
  constructor(private db: Db) {}
  private map(p: Prisma.JobPhotoGetPayload<object>): JobPhoto {
    return { ...p, kind: p.kind as JobPhoto["kind"] };
  }
  async add(p: { id: string; jobId: string; kind: JobPhoto["kind"]; fileId: string; uploadedById: string }) {
    return this.map(await this.db.jobPhoto.create({ data: p }));
  }
  async listForJobs(jobIds: string[]) {
    return (await this.db.jobPhoto.findMany({ where: { jobId: { in: jobIds } }, orderBy: { createdAt: "asc" } })).map((p) => this.map(p));
  }
  async findByFileId(fileId: string) {
    const p = await this.db.jobPhoto.findFirst({ where: { fileId } });
    return p && this.map(p);
  }
}

class PrismaRatings implements RatingRepository {
  constructor(private db: Db) {}
  create(r: { id: string; jobId: string; raterId: string; rateeId: string; stars: number; comment: string | null }): Promise<Rating> {
    return this.db.rating.create({ data: r });
  }
  findForJobs(jobIds: string[], raterId: string): Promise<Rating[]> {
    return this.db.rating.findMany({ where: { jobId: { in: jobIds }, raterId } });
  }
}

class PrismaComplaints implements ComplaintRepository {
  constructor(private db: Db) {}
  create(c: { id: string; jobId: string; filedById: string; againstId: string | null; category: string; description: string }): Promise<Complaint> {
    return this.db.complaint.create({ data: c });
  }
  findById(id: string) {
    return this.db.complaint.findUnique({ where: { id } });
  }
  list(status?: Complaint["status"][]) {
    return this.db.complaint.findMany({ where: status ? { status: { in: status } } : {}, orderBy: { createdAt: "desc" } });
  }
  resolve(id: string, patch: { status: Complaint["status"]; resolution: string | null; at: Date }) {
    return this.db.complaint.update({ where: { id }, data: { status: patch.status, resolution: patch.resolution, resolvedAt: patch.at } });
  }
}

class PrismaFavourites implements FavouriteRepository {
  constructor(private db: Db) {}
  async add(customerId: string, runnerId: string) {
    await this.db.favouriteRunner.upsert({ where: { customerId_runnerId: { customerId, runnerId } }, update: {}, create: { customerId, runnerId } });
  }
  async remove(customerId: string, runnerId: string) {
    await this.db.favouriteRunner.deleteMany({ where: { customerId, runnerId } });
  }
  async list(customerId: string) {
    return (await this.db.favouriteRunner.findMany({ where: { customerId }, orderBy: { createdAt: "desc" } })).map((f) => f.runnerId);
  }
}

class PrismaCircles implements CircleRepository {
  constructor(private db: Db) {}
  private static readonly include = { members: { include: { user: true }, orderBy: { joinedAt: "asc" } } } as const;
  private map(c: Prisma.HouseholdCircleGetPayload<{ include: typeof PrismaCircles.include }>): Circle {
    return { id: c.id, name: c.name, ownerId: c.ownerId, members: c.members.map((m) => ({ userId: m.userId, name: m.user.name, phone: m.user.phone, relation: m.relation })) };
  }
  async create(c: { id: string; name: string; ownerId: string }) {
    const row = await this.db.householdCircle.create({ data: { ...c, members: { create: [{ userId: c.ownerId, relation: "me" }] } }, include: PrismaCircles.include });
    return this.map(row);
  }
  async listForUser(userId: string) {
    const rows = await this.db.householdCircle.findMany({ where: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] }, include: PrismaCircles.include, orderBy: { createdAt: "asc" } });
    return rows.map((r) => this.map(r));
  }
  async findById(id: string) {
    const row = await this.db.householdCircle.findUnique({ where: { id }, include: PrismaCircles.include });
    return row && this.map(row);
  }
  async addMember(m: { circleId: string; userId: string; relation: string | null }) {
    await this.db.householdMember.create({ data: m });
  }
  async removeMember(circleId: string, userId: string) {
    await this.db.householdMember.deleteMany({ where: { circleId, userId } });
  }
}

function repositoriesFor(db: Db): Repositories {
  return {
    favourites: new PrismaFavourites(db),
    circles: new PrismaCircles(db),
    verifications: new PrismaVerifications(db),
    payments: new PrismaPayments(db),
    tracking: new PrismaTracking(db),
    files: new PrismaFiles(db),
    photos: new PrismaPhotos(db),
    ratings: new PrismaRatings(db),
    complaints: new PrismaComplaints(db),
    users: new PrismaUsers(db),
    runners: new PrismaRunners(db),
    addresses: new PrismaAddresses(db),
    jobs: new PrismaJobs(db),
    ledger: new PrismaLedger(db),
    panic: new PrismaPanic(db),
    otps: new PrismaOtps(db),
  };
}

export class PrismaUnitOfWork implements UnitOfWork {
  constructor(private prisma: PrismaClient) {}
  run<T>(fn: (repos: Repositories) => Promise<T>): Promise<T> {
    return this.prisma.$transaction((tx) => fn(repositoriesFor(tx)));
  }
}
