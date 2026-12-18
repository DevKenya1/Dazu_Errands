import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { escrowBalance, isBalanced } from "../../domain/ledger";
import { OFFER_TIMEOUT_MS } from "../../domain/constants";
import { CBD, WESTLANDS, createTestApp, jobBody, type TestApp } from "../../testing/testApp";

// API integration tests: real Fastify app, real use cases, real routes and validation,
// in-memory storage and mock providers. At least one test per use case that has an HTTP route.

let t: TestApp;
beforeEach(async () => {
  t = await createTestApp();
});
afterEach(async () => {
  await t.app.close();
});

const CUSTOMER_PHONE = "+254700000001";
const call = (method: "GET" | "POST" | "PUT", url: string, token?: string, payload?: unknown) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? t.auth(token) : undefined, payload: payload as object | undefined });

/** Customer + a nearby tier-1 runner + a farther tier-2 runner, and a requested job. */
async function scenario(jobOver: Record<string, unknown> = {}) {
  const customer = await t.login(CUSTOMER_PHONE, "CUSTOMER", "Wanjiku Kamau");
  const near = await t.addRunner("+254711000001", { tier: 1, lat: WESTLANDS.lat + 0.001, lng: WESTLANDS.lng });
  const mid = await t.addRunner("+254711000002", { tier: 2, lat: WESTLANDS.lat - 0.02, lng: WESTLANDS.lng });
  const res = await call("POST", "/jobs", customer.token, jobBody(jobOver));
  return { customer, near, mid, res, job: res.json() };
}

/** Runner accepts and drives the job to AT_DROPOFF. */
async function driveToDropoff(jobId: string, runnerToken: string) {
  expect((await call("POST", `/jobs/${jobId}/accept`, runnerToken)).statusCode).toBe(200);
  for (const action of ["ARRIVE_PICKUP", "CONFIRM_PICKUP", "START_TRANSIT", "ARRIVE_DROPOFF"]) {
    const r = await call("POST", `/jobs/${jobId}/advance`, runnerToken, { action });
    expect(r.statusCode, action).toBe(200);
  }
}

const ledgerBalanced = () => {
  const groups = Map.groupBy(t.uow.state.ledger, (p) => p.transactionId);
  return groups.size > 0 && [...groups.values()].every((g) => isBalanced(g));
};

describe("GET /health", () => {
  it("reports ok", async () => {
    const res = await call("GET", "/health");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "ok", service: "dazu-backend", database: "not_checked" });
  });

  it("unknown routes use the standard error shape", async () => {
    const res = await t.app.inject({ method: "GET", url: "/api/v1/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
  });

  it("serves OpenAPI docs covering the routes", async () => {
    const res = await call("GET", "/openapi.json");
    expect(res.statusCode).toBe(200);
    const doc = res.json();
    expect(doc.openapi).toMatch(/^3\./);
    expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining(["/api/v1/health", "/api/v1/jobs", "/api/v1/jobs/{id}/deliver", "/api/v1/auth/otp/verify"]));
  });
});

describe("RequestOtp / VerifyOtp / GetMe  (/auth/otp/*, /me)", () => {
  it("signs a new customer in with a texted code and returns a working token", async () => {
    const req = await call("POST", "/auth/otp/request", undefined, { phone: "0700 000 001" });
    expect(req.json()).toMatchObject({ sent: true, expiresInSeconds: 300 });
    expect(t.sms.sent[0].to).toBe("+254700000001"); // normalised
    const code = /(\d{6})/.exec(t.sms.sent[0].message)![1];

    const ver = await call("POST", "/auth/otp/verify", undefined, { phone: "0700000001", code, name: "Wanjiku Kamau" });
    expect(ver.statusCode).toBe(200);
    expect(ver.json().user).toMatchObject({ role: "CUSTOMER", name: "Wanjiku Kamau", phone: "+254700000001" });

    const me = await call("GET", "/me", ver.json().token);
    expect(me.json()).toMatchObject({ phone: "+254700000001", role: "CUSTOMER" });
  });

  it("rejects wrong codes, reuse of a code, and expired codes", async () => {
    await call("POST", "/auth/otp/request", undefined, { phone: CUSTOMER_PHONE });
    const code = /(\d{6})/.exec(t.sms.sent[0].message)![1];
    const wrong = code === "000000" ? "111111" : "000000";
    expect((await call("POST", "/auth/otp/verify", undefined, { phone: CUSTOMER_PHONE, code: wrong, name: "A B" })).json().error.code).toBe("INVALID_CODE");
    expect((await call("POST", "/auth/otp/verify", undefined, { phone: CUSTOMER_PHONE, code, name: "A B" })).statusCode).toBe(200);
    expect((await call("POST", "/auth/otp/verify", undefined, { phone: CUSTOMER_PHONE, code, name: "A B" })).statusCode).toBe(400); // used up

    await call("POST", "/auth/otp/request", undefined, { phone: CUSTOMER_PHONE });
    const code2 = /(\d{6})/.exec(t.sms.sent.at(-1)!.message)![1];
    t.clock.advance(6 * 60 * 1000);
    expect((await call("POST", "/auth/otp/verify", undefined, { phone: CUSTOMER_PHONE, code: code2 })).json().error.code).toBe("INVALID_CODE");
  });

  it("locks a code after 5 wrong guesses", async () => {
    await call("POST", "/auth/otp/request", undefined, { phone: CUSTOMER_PHONE });
    const code = /(\d{6})/.exec(t.sms.sent[0].message)![1];
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await call("POST", "/auth/otp/verify", undefined, { phone: CUSTOMER_PHONE, code: wrong, name: "A B" });
    const res = await call("POST", "/auth/otp/verify", undefined, { phone: CUSTOMER_PHONE, code, name: "A B" });
    expect(res.statusCode).toBe(429);
  });

  it("needs a name on first sign-in, and nobody can self-register as admin", async () => {
    await call("POST", "/auth/otp/request", undefined, { phone: CUSTOMER_PHONE });
    const code = /(\d{6})/.exec(t.sms.sent[0].message)![1];
    expect((await call("POST", "/auth/otp/verify", undefined, { phone: CUSTOMER_PHONE, code })).json().error.code).toBe("NAME_REQUIRED");
    expect((await call("POST", "/auth/otp/verify", undefined, { phone: CUSTOMER_PHONE, code, role: "ADMIN", name: "Eve Mallory" })).statusCode).toBe(400);
  });

  it("a runner signs up with a tier 0, offline profile", async () => {
    const runner = await t.login("+254711000009", "RUNNER", "New Runner");
    expect(t.uow.state.profiles.get(runner.userId)).toMatchObject({ tier: 0, isOnline: false });
  });

  it("rejects bad phone numbers, missing tokens and forged tokens", async () => {
    expect((await call("POST", "/auth/otp/request", undefined, { phone: "12345" })).statusCode).toBe(400);
    expect((await call("GET", "/me")).statusCode).toBe(401);
    expect((await call("GET", "/me", "not.a.jwt")).json().error.code).toBe("INVALID_TOKEN");
  });
});

describe("GetQuote  (POST /quotes)", () => {
  it("prices an errand by type and distance", async () => {
    const parcel = (await call("POST", "/quotes", undefined, { errandType: "PARCEL", pickup: WESTLANDS, dropoff: CBD })).json();
    const queue = (await call("POST", "/quotes", undefined, { errandType: "QUEUE_PAPERWORK", pickup: WESTLANDS, dropoff: CBD })).json();
    expect(parcel.priceKes).toBeGreaterThan(150);
    expect(parcel.priceKes % 10).toBe(0);
    expect(queue.priceKes).toBeGreaterThan(parcel.priceKes);
  });

  it("validates the body", async () => {
    const res = await call("POST", "/quotes", undefined, { errandType: "TELEPORT", pickup: WESTLANDS, dropoff: CBD });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION_ERROR");
  });
});

describe("RequestErrand + HoldPayment  (POST /jobs)", () => {
  it("creates the job, holds the payment in escrow and offers it to the nearest eligible runner", async () => {
    const { res, job, near, customer } = await scenario();
    expect(res.statusCode).toBe(201);
    expect(job).toMatchObject({ status: "OFFERED", offeredRunnerId: near.userId, customerId: customer.userId, errandType: "PARCEL" });
    expect(job.receiverPin).toMatch(/^\d{4}$/); // the customer sees the PIN to give the receiver
    expect(job.pickup.receiverPhone).toBe("+254711000111");

    const ledger = t.uow.state.ledger;
    expect(ledger.map((p) => `${p.kind}:${p.account}:${p.direction}`).sort()).toEqual(["HOLD:CASH:DEBIT", "HOLD:ESCROW:CREDIT"]);
    expect(escrowBalance(ledger)).toBe(job.priceKes);
    expect(ledgerBalanced()).toBe(true);
    expect(t.payments.payments.size).toBe(1);
    expect(t.sms.sent.at(-1)).toMatchObject({ to: "+254711000001" }); // the runner is told
    expect(t.uow.state.events.map((e) => e.action)).toEqual(["CREATE", "OFFER"]); // audit log
  });

  it("fails the job straight away when no runner is online", async () => {
    const customer = await t.login(CUSTOMER_PHONE, "CUSTOMER", "Wanjiku Kamau");
    const res = await call("POST", "/jobs", customer.token, jobBody());
    expect(res.statusCode).toBe(201);
    expect(res.json().status).toBe("FAILED_REASSIGN");
  });

  it("sends high-value jobs only to tier 3 runners, even if a lower tier is closer", async () => {
    const customer = await t.login(CUSTOMER_PHONE, "CUSTOMER", "Wanjiku Kamau");
    await t.addRunner("+254711000001", { tier: 2, lat: WESTLANDS.lat + 0.001, lng: WESTLANDS.lng });
    const tier3 = await t.addRunner("+254711000003", { tier: 3, lat: WESTLANDS.lat - 0.03, lng: WESTLANDS.lng });
    const res = await call("POST", "/jobs", customer.token, jobBody({ declaredValueKes: 50_000 }));
    expect(res.json()).toMatchObject({ status: "OFFERED", offeredRunnerId: tier3.userId });
  });

  it("does not take money for a job when payment fails", async () => {
    const customer = await t.login(CUSTOMER_PHONE, "CUSTOMER", "Wanjiku Kamau");
    t.payments.failNext = true;
    const res = await call("POST", "/jobs", customer.token, jobBody());
    expect(res.statusCode).toBe(402);
    expect(t.uow.state.jobs.size).toBe(0);
    expect(t.uow.state.ledger).toHaveLength(0);
  });

  it("validates input, requires sign-in, and is customers-only", async () => {
    const customer = await t.login(CUSTOMER_PHONE, "CUSTOMER", "Wanjiku Kamau");
    const runner = await t.addRunner("+254711000001", { tier: 1, lat: WESTLANDS.lat, lng: WESTLANDS.lng });
    expect((await call("POST", "/jobs", customer.token, jobBody({ description: "" }))).statusCode).toBe(400);
    expect((await call("POST", "/jobs", customer.token, { ...jobBody(), pickup: { lat: 99, lng: 0, landmark: "x" } })).statusCode).toBe(400);
    expect((await call("POST", "/jobs", undefined, jobBody())).statusCode).toBe(401);
    expect((await call("POST", "/jobs", runner.token, jobBody())).statusCode).toBe(403);
  });
});

describe("GetJob, GetJobEvents, ListMyJobs  (GET /jobs...)", () => {
  it("shows jobs only to the people involved, and keeps the PIN from runners", async () => {
    const { job, customer, near, mid } = await scenario();
    const other = await t.login("+254700000002", "CUSTOMER", "Brian Otieno");

    expect((await call("GET", `/jobs/${job.id}`, customer.token)).json().receiverPin).toBe(job.receiverPin);
    const asRunner = await call("GET", `/jobs/${job.id}`, near.token); // the offered runner may see it
    expect(asRunner.statusCode).toBe(200);
    expect(asRunner.json().receiverPin).toBeUndefined();
    expect((await call("GET", `/jobs/${job.id}`, mid.token)).statusCode).toBe(403);
    expect((await call("GET", `/jobs/${job.id}`, other.token)).statusCode).toBe(403);
    expect((await call("GET", "/jobs/missing", customer.token)).statusCode).toBe(404);
  });

  it("lists my jobs: customer's own, runner's offers", async () => {
    const { job, customer, near, mid } = await scenario();
    const other = await t.login("+254700000002", "CUSTOMER", "Brian Otieno");
    expect((await call("GET", "/jobs", customer.token)).json().jobs.map((j: { id: string }) => j.id)).toEqual([job.id]);
    expect((await call("GET", "/jobs", other.token)).json().jobs).toEqual([]);
    expect((await call("GET", "/jobs", near.token)).json().jobs.map((j: { id: string }) => j.id)).toEqual([job.id]);
    expect((await call("GET", "/jobs", mid.token)).json().jobs).toEqual([]);
  });

  it("returns the audit log", async () => {
    const { job, customer } = await scenario();
    const res = await call("GET", `/jobs/${job.id}/events`, customer.token);
    expect(res.json().events.map((e: { action: string }) => e.action)).toEqual(["CREATE", "OFFER"]);
  });
});

describe("full delivery: Accept, Advance, VerifyDeliveryPin, Complete  (+ ReleasePayment)", () => {
  it("runs REQUESTED to COMPLETED, writes a JobEvent per step and pays the runner", async () => {
    const { job, customer, near } = await scenario();
    await driveToDropoff(job.id, near.token);

    const delivered = await call("POST", `/jobs/${job.id}/deliver`, near.token, { pin: job.receiverPin });
    expect(delivered.json().status).toBe("DELIVERED");
    expect(t.uow.state.ledger).toHaveLength(2); // nothing paid out until the customer confirms

    const done = await call("POST", `/jobs/${job.id}/complete`, customer.token);
    expect(done.json().status).toBe("COMPLETED");

    expect(t.uow.state.events.map((e) => e.action)).toEqual([
      "CREATE", "OFFER", "ACCEPT", "ARRIVE_PICKUP", "CONFIRM_PICKUP", "START_TRANSIT", "ARRIVE_DROPOFF", "DELIVER", "COMPLETE",
    ]);
    const stored = t.uow.state.jobs.get(job.id)!;
    const ledger = t.uow.state.ledger;
    expect(ledger.find((p) => p.account === "RUNNER_EARNINGS")).toMatchObject({ amountKes: stored.priceKes - stored.platformFeeKes, userId: near.userId });
    expect(ledger.find((p) => p.account === "PLATFORM_REVENUE")?.amountKes).toBe(stored.platformFeeKes);
    expect(escrowBalance(ledger)).toBe(0);
    expect(ledgerBalanced()).toBe(true);
  });

  it("only the offered runner can accept; the job can't skip steps", async () => {
    const { job, near, mid } = await scenario();
    expect((await call("POST", `/jobs/${job.id}/accept`, mid.token)).statusCode).toBe(403);
    expect((await call("POST", `/jobs/${job.id}/accept`, near.token)).statusCode).toBe(200);
    const skip = await call("POST", `/jobs/${job.id}/advance`, near.token, { action: "CONFIRM_PICKUP" });
    expect(skip.statusCode).toBe(409);
    expect(skip.json().error.code).toBe("ILLEGAL_TRANSITION");
    expect((await call("POST", `/jobs/${job.id}/advance`, mid.token, { action: "ARRIVE_PICKUP" })).statusCode).toBe(403);
    expect((await call("POST", `/jobs/${job.id}/advance`, near.token, { action: "FLY" })).statusCode).toBe(400);
  });

  it("customers cannot act as runners, and runners cannot complete jobs", async () => {
    const { job, customer, near } = await scenario();
    expect((await call("POST", `/jobs/${job.id}/accept`, customer.token)).statusCode).toBe(403);
    await driveToDropoff(job.id, near.token);
    await call("POST", `/jobs/${job.id}/deliver`, near.token, { pin: job.receiverPin });
    expect((await call("POST", `/jobs/${job.id}/complete`, near.token)).statusCode).toBe(403);
  });

  it("refuses a wrong PIN, counts the attempt, and locks after five", async () => {
    const { job, near } = await scenario();
    await driveToDropoff(job.id, near.token);
    const wrong = job.receiverPin === "0000" ? "1111" : "0000";

    const first = await call("POST", `/jobs/${job.id}/deliver`, near.token, { pin: wrong });
    expect(first.statusCode).toBe(400);
    expect(first.json().error.code).toBe("WRONG_PIN");
    expect(t.uow.state.jobs.get(job.id)).toMatchObject({ status: "AT_DROPOFF", pinAttempts: 1 }); // saved even though the request failed
    expect(t.uow.state.events.at(-1)?.action).toBe("PIN_REJECTED");

    for (let i = 0; i < 4; i++) await call("POST", `/jobs/${job.id}/deliver`, near.token, { pin: wrong });
    const locked = await call("POST", `/jobs/${job.id}/deliver`, near.token, { pin: job.receiverPin });
    expect(locked.statusCode).toBe(409);
    expect(locked.json().error.code).toBe("PIN_LOCKED");
    expect((await call("POST", `/jobs/${job.id}/deliver`, near.token, { pin: "12" })).statusCode).toBe(400); // not 4 digits
  });
});

describe("offers: timeout, DeclineJob, OfferJob (dispatch)", () => {
  it("after 3 minutes the offer expires, then moves to the next nearest runner", async () => {
    const { job, near, mid } = await scenario();
    expect(job.offeredRunnerId).toBe(near.userId);

    t.clock.advance(OFFER_TIMEOUT_MS - 1000);
    expect(await t.useCases.dispatchPendingJobs.execute()).toBe(0); // still live

    t.clock.advance(2000);
    const late = await call("POST", `/jobs/${job.id}/accept`, near.token);
    expect(late.statusCode).toBe(409);
    expect(late.json().error.code).toBe("OFFER_EXPIRED");

    expect(await t.useCases.dispatchPendingJobs.execute()).toBe(1);
    const moved = (await call("GET", `/jobs/${job.id}`, mid.token)).json();
    expect(moved).toMatchObject({ status: "OFFERED", offeredRunnerId: mid.userId });
    expect((await call("POST", `/jobs/${job.id}/accept`, near.token)).statusCode).toBe(403); // no longer theirs
    expect((await call("POST", `/jobs/${job.id}/accept`, mid.token)).statusCode).toBe(200);
  });

  it("after the last runner times out the job becomes FAILED_REASSIGN", async () => {
    const { job, customer } = await scenario();
    t.clock.advance(OFFER_TIMEOUT_MS + 1000);
    await t.useCases.dispatchPendingJobs.execute(); // near -> mid
    t.clock.advance(OFFER_TIMEOUT_MS + 1000);
    await t.useCases.dispatchPendingJobs.execute(); // mid -> nobody
    expect((await call("GET", `/jobs/${job.id}`, customer.token)).json().status).toBe("FAILED_REASSIGN");
  });

  it("a runner who declines sends the job straight to the next runner", async () => {
    const { job, near, mid } = await scenario();
    const res = await call("POST", `/jobs/${job.id}/decline`, near.token);
    expect(res.json()).toMatchObject({ status: "OFFERED", offeredRunnerId: mid.userId });
  });

  it("an admin can re-run dispatch for a FAILED_REASSIGN job once a runner is available", async () => {
    const customer = await t.login(CUSTOMER_PHONE, "CUSTOMER", "Wanjiku Kamau");
    const job = (await call("POST", "/jobs", customer.token, jobBody())).json();
    expect(job.status).toBe("FAILED_REASSIGN");
    await t.insertUser({ id: "admin1", role: "ADMIN", name: "Dazu Admin", phone: "+254722000000" });
    const admin = await t.login("+254722000000");
    const runner = await t.addRunner("+254711000001", { tier: 1, lat: WESTLANDS.lat, lng: WESTLANDS.lng });

    expect((await call("POST", `/jobs/${job.id}/dispatch`, customer.token)).statusCode).toBe(403);
    const res = await call("POST", `/jobs/${job.id}/dispatch`, admin.token);
    expect(res.json()).toMatchObject({ status: "OFFERED", offeredRunnerId: runner.userId });
  });
});

describe("CancelJob (+ refund)", () => {
  it("refunds the customer when they cancel before pickup", async () => {
    const { job, customer } = await scenario();
    const res = await call("POST", `/jobs/${job.id}/cancel`, customer.token, { reason: "plans changed" });
    expect(res.json().status).toBe("CANCELLED");
    expect(t.uow.state.ledger.map((p) => p.kind).sort()).toEqual(["HOLD", "HOLD", "REFUND", "REFUND"]);
    expect(escrowBalance(t.uow.state.ledger)).toBe(0);
    expect(ledgerBalanced()).toBe(true);
    expect([...t.payments.payments.values()][0].status).toBe("REFUNDED");
  });

  it("cannot cancel after pickup, or cancel someone else's job", async () => {
    const { job, customer, near } = await scenario();
    const other = await t.login("+254700000002", "CUSTOMER", "Brian Otieno");
    expect((await call("POST", `/jobs/${job.id}/cancel`, other.token)).statusCode).toBe(403);
    await call("POST", `/jobs/${job.id}/accept`, near.token);
    await call("POST", `/jobs/${job.id}/advance`, near.token, { action: "ARRIVE_PICKUP" });
    await call("POST", `/jobs/${job.id}/advance`, near.token, { action: "CONFIRM_PICKUP" });
    expect((await call("POST", `/jobs/${job.id}/cancel`, customer.token)).statusCode).toBe(409);
  });
});

describe("DisputeJob + ResolveDispute", () => {
  async function disputed() {
    const s = await scenario();
    await driveToDropoff(s.job.id, s.near.token);
    await call("POST", `/jobs/${s.job.id}/deliver`, s.near.token, { pin: s.job.receiverPin });
    expect((await call("POST", `/jobs/${s.job.id}/dispute`, s.customer.token, { reason: "item damaged" })).json().status).toBe("DISPUTED");
    await t.insertUser({ id: "admin1", role: "ADMIN", name: "Dazu Admin", phone: "+254722000000" });
    return { ...s, admin: await t.login("+254722000000") };
  }

  it("freezes the money; an admin upholding the dispute refunds the customer", async () => {
    const { job, customer, near, admin } = await disputed();
    expect(t.uow.state.ledger).toHaveLength(2); // still in escrow
    expect((await call("POST", `/jobs/${job.id}/resolve-dispute`, customer.token, { outcome: "REFUND" })).statusCode).toBe(403);
    expect((await call("POST", `/jobs/${job.id}/complete`, customer.token)).statusCode).toBe(409);
    expect((await call("POST", `/jobs/${job.id}/accept`, near.token)).statusCode).toBe(409);

    const res = await call("POST", `/jobs/${job.id}/resolve-dispute`, admin.token, { outcome: "REFUND" });
    expect(res.json().status).toBe("CANCELLED");
    expect(t.uow.state.ledger.some((p) => p.kind === "REFUND")).toBe(true);
    expect(escrowBalance(t.uow.state.ledger)).toBe(0);
    expect(ledgerBalanced()).toBe(true);
  });

  it("an admin rejecting the dispute pays the runner", async () => {
    const { job, near, admin } = await disputed();
    const res = await call("POST", `/jobs/${job.id}/resolve-dispute`, admin.token, { outcome: "RELEASE" });
    expect(res.json().status).toBe("COMPLETED");
    expect(t.uow.state.ledger.find((p) => p.account === "RUNNER_EARNINGS")?.userId).toBe(near.userId);
    expect(escrowBalance(t.uow.state.ledger)).toBe(0);
    expect(ledgerBalanced()).toBe(true);
  });
});

describe("SetRunnerOnline, UpdateRunnerLocation  (/runners/me/*)", () => {
  it("unverified (tier 0) runners cannot go online", async () => {
    const runner = await t.login("+254711000009", "RUNNER", "New Runner");
    const res = await call("PUT", "/runners/me/status", runner.token, { isOnline: true });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("NOT_VERIFIED");
  });

  it("verified runners go online, report a location and are then offered jobs", async () => {
    const customer = await t.login(CUSTOMER_PHONE, "CUSTOMER", "Wanjiku Kamau");
    const runner = await t.addRunner("+254711000001", { tier: 1, lat: 0, lng: 0, online: false });
    expect((await call("PUT", "/runners/me/status", runner.token, { isOnline: true })).json().isOnline).toBe(true);
    const loc = await call("PUT", "/runners/me/location", runner.token, WESTLANDS);
    expect(loc.json().lastLocation).toEqual(WESTLANDS);
    expect((await call("GET", "/runners/me", runner.token)).json()).toMatchObject({ tier: 1, isOnline: true });
    const job = (await call("POST", "/jobs", customer.token, jobBody())).json();
    expect(job.offeredRunnerId).toBe(runner.userId);
  });

  it("customers cannot use runner routes; locations are validated", async () => {
    const customer = await t.login(CUSTOMER_PHONE, "CUSTOMER", "Wanjiku Kamau");
    const runner = await t.addRunner("+254711000001", { tier: 1, lat: 0, lng: 0 });
    expect((await call("PUT", "/runners/me/status", customer.token, { isOnline: true })).statusCode).toBe(403);
    expect((await call("PUT", "/runners/me/location", runner.token, { lat: 200, lng: 0 })).statusCode).toBe(400);
  });
});

describe("RaisePanicAlert  (POST /panic)", () => {
  it("stores an alert for a job the user is part of", async () => {
    const { job, customer } = await scenario();
    const res = await call("POST", "/panic", customer.token, { jobId: job.id, location: WESTLANDS });
    expect(res.statusCode).toBe(201);
    expect(res.json().status).toBe("ACTIVE");
    expect(t.uow.state.panics[0]).toMatchObject({ userId: customer.userId, jobId: job.id, lat: WESTLANDS.lat });
  });

  it("works without a job, but not for someone else's job, and not for admins", async () => {
    const { job } = await scenario();
    const other = await t.login("+254700000002", "CUSTOMER", "Brian Otieno");
    expect((await call("POST", "/panic", other.token, {})).statusCode).toBe(201);
    expect((await call("POST", "/panic", other.token, { jobId: job.id })).statusCode).toBe(403);
    await t.insertUser({ id: "admin1", role: "ADMIN", name: "Dazu Admin", phone: "+254722000000" });
    const admin = await t.login("+254722000000");
    expect((await call("POST", "/panic", admin.token, {})).statusCode).toBe(403);
  });
});

describe("Realtime: GET /jobs/:id/stream (Server-Sent Events)", () => {
  it("streams the current status, then status changes and runner location", async () => {
    const { job, customer, near } = await scenario();
    await t.app.listen({ port: 0, host: "127.0.0.1" });
    const addr = t.app.server.address() as { port: number };
    const abort = new AbortController();

    const denied = await fetch(`http://127.0.0.1:${addr.port}/api/v1/jobs/${job.id}/stream`, { signal: abort.signal });
    expect(denied.status).toBe(401); // no token

    const res = await fetch(`http://127.0.0.1:${addr.port}/api/v1/jobs/${job.id}/stream?access_token=${customer.token}`, { signal: abort.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let received = "";
    const waitFor = async (needle: string) => {
      const deadline = Date.now() + 3000;
      while (!received.includes(needle) && Date.now() < deadline) {
        const { value, done } = await Promise.race([
          reader.read(),
          new Promise<{ value: undefined; done: true }>((r) => setTimeout(() => r({ value: undefined, done: true }), 3000)),
        ]);
        if (done) break;
        received += decoder.decode(value);
      }
      expect(received).toContain(needle);
    };

    await waitFor('"action":"SNAPSHOT"');
    await call("POST", `/jobs/${job.id}/accept`, near.token);
    await waitFor('"status":"ACCEPTED"');
    await call("PUT", "/runners/me/location", near.token, { lat: -1.27, lng: 36.81 });
    await waitFor('"type":"runner.location"');

    abort.abort();
  });
});

describe("dispatch ignores runners whose location is older than 10 minutes", () => {
  it("skips a stale runner for a fresh one, and wakes up again when the runner reports a new location", async () => {
    const customer = await t.login(CUSTOMER_PHONE, "CUSTOMER", "Wanjiku Kamau");
    const nearRunner = await t.addRunner("+254711000001", { tier: 1, lat: WESTLANDS.lat + 0.001, lng: WESTLANDS.lng });
    const farRunner = await t.addRunner("+254711000002", { tier: 1, lat: WESTLANDS.lat - 0.02, lng: WESTLANDS.lng });
    t.clock.advance(11 * 60 * 1000);
    await call("PUT", "/runners/me/location", farRunner.token, { lat: WESTLANDS.lat - 0.02, lng: WESTLANDS.lng }); // only the far one reports

    const job = (await call("POST", "/jobs", customer.token, jobBody())).json();
    expect(job).toMatchObject({ status: "OFFERED", offeredRunnerId: farRunner.userId }); // the nearer one went quiet

    await call("PUT", "/runners/me/location", nearRunner.token, { lat: WESTLANDS.lat + 0.001, lng: WESTLANDS.lng });
    const second = (await call("POST", "/jobs", customer.token, jobBody())).json();
    expect(second.offeredRunnerId).toBe(nearRunner.userId); // back in play
  });

  it("with only stale runners the job fails over to FAILED_REASSIGN instead of waiting on a dead phone", async () => {
    const customer = await t.login(CUSTOMER_PHONE, "CUSTOMER", "Wanjiku Kamau");
    await t.addRunner("+254711000001", { tier: 1, lat: WESTLANDS.lat, lng: WESTLANDS.lng });
    t.clock.advance(15 * 60 * 1000);
    expect((await call("POST", "/jobs", customer.token, jobBody())).json().status).toBe("FAILED_REASSIGN");
  });
});