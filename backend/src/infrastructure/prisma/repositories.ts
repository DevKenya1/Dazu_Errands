import type { Prisma, PrismaClient } from "@prisma/client";
import type {
  AddressRepository,
  JobRepository,
  LedgerRepository,
  NewJob,
  NewJobEvent,
  OtpRepository,
  PanicRepository,
  Repositories,
  RunnerRepository,
  UnitOfWork,
  UserRepository,
} from "../../application/ports/repositories";
import type { Address, Job, JobEvent, PanicAlert, RunnerProfile, User } from "../../domain/entities";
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
  async listDispatchCandidates(): Promise<RunnerCandidate[]> {
    const rows = await this.db.runnerProfile.findMany({ where: { isOnline: true, tier: { gte: 1 } } });
    return rows.map((p) => ({ userId: p.userId, tier: p.tier, isOnline: p.isOnline, lat: numOrNull(p.lastLat), lng: numOrNull(p.lastLng) }));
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
  async update(id: string, expectedStatus: Job["status"], patch: JobPatch) {
    const res = await this.db.job.updateMany({ where: { id, status: expectedStatus }, data: patch });
    return res.count === 1;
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
  async create(a: { id: string; userId: string; jobId: string | null; lat: number | null; lng: number | null; at: Date }): Promise<PanicAlert> {
    const r = await this.db.panicAlert.create({
      data: { id: a.id, userId: a.userId, jobId: a.jobId, lat: a.lat, lng: a.lng, createdAt: a.at },
    });
    return { id: r.id, userId: r.userId, jobId: r.jobId, lat: numOrNull(r.lat), lng: numOrNull(r.lng), status: r.status, createdAt: r.createdAt };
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

function repositoriesFor(db: Db): Repositories {
  return {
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
