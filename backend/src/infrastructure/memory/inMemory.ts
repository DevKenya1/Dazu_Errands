import type {
  NewJob,
  NewJobEvent,
  OtpRecord,
  Repositories,
  UnitOfWork,
} from "../../application/ports/repositories";
import type { Address, Circle, Complaint, Job, JobEvent, JobPhoto, PaymentIntent, PanicAlert, Rating, RunnerProfile, StoredFile, TrackingLink, User, Verification } from "../../domain/entities";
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
  favourites: { customerId: string; runnerId: string }[];
  circles: Map<string, { id: string; name: string; ownerId: string; members: { userId: string; relation: string | null }[] }>;
  verifications: Map<string, Verification>;
  /** When each ledger posting was written (parallel to `ledger`). */
  ledgerTimes: Date[];
  intents: Map<string, PaymentIntent>;
  links: Map<string, TrackingLink>;
  files: Map<string, StoredFile>;
  photos: JobPhoto[];
  ratings: Rating[];
  complaints: Map<string, Complaint>;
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
  favourites: [],
  circles: new Map(),
  verifications: new Map(),
  ledgerTimes: [],
  intents: new Map(),
  links: new Map(),
  files: new Map(),
  photos: [],
  ratings: [],
  complaints: new Map(),
  seq: 0,
});

function reposFor(s: MemoryState): Repositories {
  const hydrate = (row: MemoryState["jobs"] extends Map<string, infer R> ? R : never): Job => {
    const { pickupAddressId, dropoffAddressId, ...rest } = row;
    return { ...rest, pickup: s.addresses.get(pickupAddressId)!, dropoff: s.addresses.get(dropoffAddressId)!, attemptedRunnerIds: [...rest.attemptedRunnerIds] };
  };
  const listJobs = (pred: (j: Job) => boolean) =>
    [...s.jobs.values()].map(hydrate).filter(pred).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  const circleView = (c: NonNullable<ReturnType<typeof s.circles.get>>): Circle => ({
    id: c.id,
    name: c.name,
    ownerId: c.ownerId,
    members: c.members.map((m) => ({ userId: m.userId, relation: m.relation, name: s.users.get(m.userId)?.name ?? "?", phone: s.users.get(m.userId)?.phone ?? "" })),
  });

  return {
    favourites: {
      async add(customerId, runnerId) {
        if (!s.favourites.some((f) => f.customerId === customerId && f.runnerId === runnerId)) s.favourites.push({ customerId, runnerId });
      },
      async remove(customerId, runnerId) { s.favourites = s.favourites.filter((f) => !(f.customerId === customerId && f.runnerId === runnerId)); },
      async list(customerId) { return s.favourites.filter((f) => f.customerId === customerId).map((f) => f.runnerId).reverse(); },
    },
    circles: {
      async create(c) {
        s.circles.set(c.id, { ...c, members: [{ userId: c.ownerId, relation: "me" }] });
        return circleView(s.circles.get(c.id)!);
      },
      async listForUser(userId) {
        return [...s.circles.values()].filter((c) => c.ownerId === userId || c.members.some((m) => m.userId === userId)).map(circleView);
      },
      async findById(id) { const c = s.circles.get(id); return c ? circleView(c) : null; },
      async addMember(m) { s.circles.get(m.circleId)!.members.push({ userId: m.userId, relation: m.relation }); },
      async removeMember(circleId, userId) {
        const c = s.circles.get(circleId);
        if (c) c.members = c.members.filter((m) => m.userId !== userId);
      },
    },
    verifications: {
      async create(v) {
        const row: Verification = { ...v, status: "PENDING", notes: null, reviewedById: null, reviewedAt: null, createdAt: new Date(++s.seq) };
        s.verifications.set(v.id, row);
        return row;
      },
      async findById(id) { return s.verifications.get(id) ?? null; },
      async listForRunner(runnerId) { return [...s.verifications.values()].filter((v) => v.runnerId === runnerId); },
      async listByStatus(status) { return [...s.verifications.values()].filter((v) => status.includes(v.status)); },
      async review(id, p) {
        const v = { ...s.verifications.get(id)!, status: p.status, notes: p.notes, reviewedById: p.reviewedById, reviewedAt: p.at };
        s.verifications.set(id, v);
        return v;
      },
    },
    payments: {
      async create(i) {
        const intent: PaymentIntent = { ...i, status: "PENDING", jobId: null, failureReason: null, createdAt: new Date() };
        s.intents.set(i.id, intent);
        return intent;
      },
      async findById(id) { return s.intents.get(id) ?? null; },
      async transition(id, expected, patch) {
        const cur = s.intents.get(id);
        if (!cur || cur.status !== expected) return false;
        s.intents.set(id, { ...cur, ...patch });
        return true;
      },
    },
    tracking: {
      async create(l) {
        const link: TrackingLink = { ...l, createdAt: new Date(), revokedAt: null };
        s.links.set(l.token, link);
        return link;
      },
      async findByToken(token) { return s.links.get(token) ?? null; },
      async findActiveForJob(jobId, now) {
        return [...s.links.values()].find((l) => l.jobId === jobId && !l.revokedAt && l.expiresAt.getTime() > now.getTime()) ?? null;
      },
      async revokeForJob(jobId, at) {
        for (const [k, l] of s.links) if (l.jobId === jobId && !l.revokedAt) s.links.set(k, { ...l, revokedAt: at });
      },
    },
    files: {
      async create(f) {
        const file: StoredFile = { ...f, createdAt: new Date() };
        s.files.set(f.id, file);
        return file;
      },
      async findById(id) { return s.files.get(id) ?? null; },
    },
    photos: {
      async add(p) {
        const photo: JobPhoto = { ...p, createdAt: new Date() };
        s.photos.push(photo);
        return photo;
      },
      async listForJobs(jobIds) { return s.photos.filter((p) => jobIds.includes(p.jobId)); },
      async findByFileId(fileId) { return s.photos.find((p) => p.fileId === fileId) ?? null; },
    },
    ratings: {
      async create(r) {
        const rating: Rating = { ...r, createdAt: new Date() };
        s.ratings.push(rating);
        return rating;
      },
      async findForJobs(jobIds, raterId) { return s.ratings.filter((r) => jobIds.includes(r.jobId) && r.raterId === raterId); },
    },
    complaints: {
      async create(c) {
        const complaint: Complaint = { ...c, status: "OPEN", resolution: null, createdAt: new Date(), resolvedAt: null };
        s.complaints.set(c.id, complaint);
        return complaint;
      },
      async findById(id) { return s.complaints.get(id) ?? null; },
      async list(status) {
        return [...s.complaints.values()].filter((c) => !status || status.includes(c.status)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      },
      async resolve(id, patch) {
        const c = { ...s.complaints.get(id)!, status: patch.status, resolution: patch.resolution, resolvedAt: patch.at };
        s.complaints.set(id, c);
        return c;
      },
    },
    users: {
      async findById(id) { return s.users.get(id) ?? null; },
      async findByPhone(phone) { return [...s.users.values()].find((u) => u.phone === phone) ?? null; },
      async findByIds(ids) { return ids.map((id) => s.users.get(id)).filter((u): u is User => !!u); },
      async create(u) {
        const user: User = { ...u, isActive: true };
        s.users.set(u.id, user);
        return user;
      },
    },
    runners: {
      async getProfile(userId) { return s.profiles.get(userId) ?? null; },
      async getProfiles(userIds) { return userIds.map((id) => s.profiles.get(id)).filter((p): p is RunnerProfile => !!p); },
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
      async setTier(userId, tier) {
        const p = { ...s.profiles.get(userId)!, tier };
        s.profiles.set(userId, p);
        return p;
      },
      async listAll() { return [...s.profiles.values()]; },
      async listDispatchCandidates() {
        return [...s.profiles.values()]
          .filter((p) => p.isOnline && p.tier >= 1)
          .map((p) => ({ userId: p.userId, tier: p.tier, isOnline: p.isOnline, lat: p.lastLat, lng: p.lastLng, lastLocationAt: p.lastLocationAt }));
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
          id: j.id, customerId: j.customerId, runnerId: null, errandType: j.errandType, description: j.description, contents: j.contents,
          status: "REQUESTED", pickupAddressId: j.pickupAddressId, dropoffAddressId: j.dropoffAddressId,
          distanceKm: j.distanceKm, priceKes: j.priceKes, platformFeeKes: j.platformFeeKes, declaredValueKes: j.declaredValueKes,
          receiverPin: j.receiverPin, pinAttempts: 0, offeredRunnerId: null, offerExpiresAt: null, attemptedRunnerIds: [],
          paymentRef: j.paymentRef, refundPending: false, cancelReason: null, createdAt: now, updatedAt: now,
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
      async listForAdmin(scope, limit) {
        const filter = scope === "active" ? (j: Job) => !["COMPLETED", "CANCELLED"].includes(j.status) : scope === "disputed" ? (j: Job) => j.status === "DISPUTED" : () => true;
        return listJobs(filter).slice(0, limit);
      },
      async update(id, expectedStatus, patch: JobPatch) {
        const row = s.jobs.get(id);
        if (!row || row.status !== expectedStatus) return false;
        s.jobs.set(id, { ...row, ...patch, updatedAt: new Date() });
        return true;
      },
      async setRefundPending(id, pending) {
        const row = s.jobs.get(id);
        if (row) s.jobs.set(id, { ...row, refundPending: pending });
      },
      async listRefundPending() { return listJobs((j) => j.refundPending); },
      async addEvent(e: NewJobEvent) {
        s.events.push({ id: `evt_${++s.seq}`, jobId: e.jobId, action: e.action, fromStatus: e.fromStatus, toStatus: e.toStatus, actorRole: e.actorRole, actorId: e.actorId, metadata: e.metadata, createdAt: e.at });
      },
      async listEvents(jobId) { return s.events.filter((e) => e.jobId === jobId); },
    },
    ledger: {
      async add(postings) {
        s.ledger.push(...postings);
        s.ledgerTimes.push(...postings.map(() => new Date()));
      },
      async earningsFor(userId) {
        return s.ledger
          .map((p, i) => ({ p, at: s.ledgerTimes[i] }))
          .filter(({ p }) => p.userId === userId && p.account === "RUNNER_EARNINGS" && p.kind === "RELEASE")
          .map(({ p, at }) => ({ jobId: p.jobId, amountKes: p.amountKes, at }))
          .reverse();
      },
      async forJob(jobId) { return s.ledger.filter((p) => p.jobId === jobId); },
    },
    panic: {
      async create(a) {
        const alert: PanicAlert = { id: a.id, userId: a.userId, jobId: a.jobId, lat: a.lat, lng: a.lng, status: "ACTIVE", createdAt: a.at, acknowledgedAt: null, resolvedAt: null };
        s.panics.push(alert);
        return alert;
      },
      async findById(id) { return s.panics.find((p) => p.id === id) ?? null; },
      async list(status) { return s.panics.filter((p) => !status || status.includes(p.status)).slice().reverse(); },
      async update(id, patch) {
        const i = s.panics.findIndex((p) => p.id === id);
        s.panics[i] = { ...s.panics[i], ...patch };
        return s.panics[i];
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
