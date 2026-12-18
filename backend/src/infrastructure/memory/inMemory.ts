import type {
  NewJob,
  NewJobEvent,
  OtpRecord,
  Repositories,
  UnitOfWork,
} from "../../application/ports/repositories";
import type { Address, Job, JobEvent, PanicAlert, RunnerProfile, User } from "../../domain/entities";
import type { JobPatch } from "../../domain/jobStateMachine";
import type { Posting } from "../../domain/ledger";

/**
 * In-memory implementation of every repository. Used by the API integration tests so they run in
 * milliseconds without a database, and proves the application layer doesn't depend on Prisma.
 * The unit of work copies the state first and restores it if the callback throws (a rollback).
 */
export interface MemoryState {
  users: Map<string, User>;
  profiles: Map<string, RunnerProfile>;
  addresses: Map<string, Address>;
  /** Job rows keep address ids; they are joined back in when read. */
  jobs: Map<string, Omit<Job, "pickup" | "dropoff"> & { pickupAddressId: string; dropoffAddressId: string }>;
  events: JobEvent[];
  ledger: Posting[];
  panics: PanicAlert[];
  otps: Map<string, OtpRecord>;
  seq: number;
}

export const emptyState = (): MemoryState => ({
  users: new Map(),
  profiles: new Map(),
  addresses: new Map(),
  jobs: new Map(),
  events: [],
  ledger: [],
  panics: [],
  otps: new Map(),
  seq: 0,
});

function reposFor(s: MemoryState): Repositories {
  const hydrate = (row: MemoryState["jobs"] extends Map<string, infer R> ? R : never): Job => {
    const { pickupAddressId, dropoffAddressId, ...rest } = row;
    return { ...rest, pickup: s.addresses.get(pickupAddressId)!, dropoff: s.addresses.get(dropoffAddressId)!, attemptedRunnerIds: [...rest.attemptedRunnerIds] };
  };
  const listJobs = (pred: (j: Job) => boolean) =>
    [...s.jobs.values()].map(hydrate).filter(pred).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  return {
    users: {
      async findById(id) { return s.users.get(id) ?? null; },
      async findByPhone(phone) { return [...s.users.values()].find((u) => u.phone === phone) ?? null; },
      async create(u) {
        const user: User = { ...u, isActive: true };
        s.users.set(u.id, user);
        return user;
      },
    },
    runners: {
      async getProfile(userId) { return s.profiles.get(userId) ?? null; },
      async createProfile(userId) {
        const p: RunnerProfile = { userId, tier: 0, isOnline: false, lastLat: null, lastLng: null, lastLocationAt: null };
        s.profiles.set(userId, p);
        return p;
      },
      async setOnline(userId, isOnline) {
        const p = { ...s.profiles.get(userId)!, isOnline };
        s.profiles.set(userId, p);
        return p;
      },
      async setLocation(userId, lat, lng, at) {
        const p = { ...s.profiles.get(userId)!, lastLat: lat, lastLng: lng, lastLocationAt: at };
        s.profiles.set(userId, p);
        return p;
      },
      async listDispatchCandidates() {
        return [...s.profiles.values()]
          .filter((p) => p.isOnline && p.tier >= 1)
          .map((p) => ({ userId: p.userId, tier: p.tier, isOnline: p.isOnline, lat: p.lastLat, lng: p.lastLng }));
      },
    },
    addresses: {
      async create(a) {
        const addr: Address = { id: a.id, lat: a.lat, lng: a.lng, landmark: a.landmark, receiverName: a.receiverName ?? null, receiverPhone: a.receiverPhone ?? null };
        s.addresses.set(a.id, addr);
        return addr;
      },
    },
    jobs: {
      async create(j: NewJob) {
        const now = new Date();
        s.jobs.set(j.id, {
          id: j.id, customerId: j.customerId, runnerId: null, errandType: j.errandType, description: j.description,
          status: "REQUESTED", pickupAddressId: j.pickupAddressId, dropoffAddressId: j.dropoffAddressId,
          distanceKm: j.distanceKm, priceKes: j.priceKes, platformFeeKes: j.platformFeeKes, declaredValueKes: j.declaredValueKes,
          receiverPin: j.receiverPin, pinAttempts: 0, offeredRunnerId: null, offerExpiresAt: null, attemptedRunnerIds: [],
          paymentRef: j.paymentRef, cancelReason: null, createdAt: now, updatedAt: now,
        });
        return hydrate(s.jobs.get(j.id)!);
      },
      async findById(id) {
        const row = s.jobs.get(id);
        return row ? hydrate(row) : null;
      },
      async listForCustomer(customerId) { return listJobs((j) => j.customerId === customerId); },
      async listForRunner(runnerId) { return listJobs((j) => j.runnerId === runnerId); },
      async listOfferedTo(runnerId) { return listJobs((j) => j.offeredRunnerId === runnerId && j.status === "OFFERED"); },
      async listActiveForRunner(runnerId) {
        return listJobs((j) => j.runnerId === runnerId && ["ACCEPTED", "AT_PICKUP", "PICKED_UP", "IN_TRANSIT", "AT_DROPOFF"].includes(j.status));
      },
      async listAwaitingRunner() { return listJobs((j) => j.status === "REQUESTED" || j.status === "OFFERED"); },
      async update(id, expectedStatus, patch: JobPatch) {
        const row = s.jobs.get(id);
        if (!row || row.status !== expectedStatus) return false;
        s.jobs.set(id, { ...row, ...patch, updatedAt: new Date() });
        return true;
      },
      async addEvent(e: NewJobEvent) {
        s.events.push({ id: `evt_${++s.seq}`, jobId: e.jobId, action: e.action, fromStatus: e.fromStatus, toStatus: e.toStatus, actorRole: e.actorRole, actorId: e.actorId, metadata: e.metadata, createdAt: e.at });
      },
      async listEvents(jobId) { return s.events.filter((e) => e.jobId === jobId); },
    },
    ledger: {
      async add(postings) { s.ledger.push(...postings); },
      async forJob(jobId) { return s.ledger.filter((p) => p.jobId === jobId); },
    },
    panic: {
      async create(a) {
        const alert: PanicAlert = { id: a.id, userId: a.userId, jobId: a.jobId, lat: a.lat, lng: a.lng, status: "ACTIVE", createdAt: a.at };
        s.panics.push(alert);
        return alert;
      },
    },
    otps: {
      async save(rec) { s.otps.set(rec.phone, { ...rec, attempts: 0 }); },
      async find(phone) { return s.otps.get(phone) ?? null; },
      async incrementAttempts(phone) {
        const r = s.otps.get(phone);
        if (r) s.otps.set(phone, { ...r, attempts: r.attempts + 1 });
      },
      async delete(phone) { s.otps.delete(phone); },
    },
  };
}

export class InMemoryUnitOfWork implements UnitOfWork {
  constructor(public state: MemoryState = emptyState()) {}

  async run<T>(fn: (repos: Repositories) => Promise<T>): Promise<T> {
    const backup = structuredClone(this.state);
    try {
      return await fn(reposFor(this.state));
    } catch (e) {
      Object.assign(this.state, backup); // rollback
      throw e;
    }
  }
}
