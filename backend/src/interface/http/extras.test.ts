import { afterEach, describe, expect, it, vi } from "vitest";
import { DarajaPaymentProvider } from "../../infrastructure/adapters/daraja";
import { loadConfig } from "../../infrastructure/config";
import { WESTLANDS, createTestApp, jobBody, type TestApp } from "../../testing/testApp";

// P1 extras: failed-refund retry, favourite runners, household circles, the Daraja sandbox skeleton.

let t: TestApp;
afterEach(async () => {
  await t.app.close();
});

const call = (method: "GET" | "POST" | "DELETE", url: string, token?: string, payload?: unknown) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? t.auth(token) : undefined, payload: payload as object | undefined });

async function completedJob() {
  t = await createTestApp();
  const customer = await t.login("+254700000001", "CUSTOMER", "Wanjiku Kamau");
  const runner = await t.addRunner("+254711000001", { tier: 2, lat: WESTLANDS.lat, lng: WESTLANDS.lng });
  const job = (await call("POST", "/jobs", customer.token, jobBody())).json();
  await call("POST", `/jobs/${job.id}/accept`, runner.token);
  for (const action of ["ARRIVE_PICKUP", "CONFIRM_PICKUP", "START_TRANSIT", "ARRIVE_DROPOFF"]) await call("POST", `/jobs/${job.id}/advance`, runner.token, { action });
  await call("POST", `/jobs/${job.id}/deliver`, runner.token, { pin: job.receiverPin });
  await call("POST", `/jobs/${job.id}/complete`, customer.token);
  return { customer, runner, job };
}

describe("RetryFailedRefunds", () => {
  it("remembers a refund the provider rejected and completes it on the next worker tick", async () => {
    t = await createTestApp();
    const customer = await t.login("+254700000001", "CUSTOMER", "Wanjiku Kamau");
    await t.addRunner("+254711000001", { tier: 1, lat: WESTLANDS.lat, lng: WESTLANDS.lng });
    const job = (await call("POST", "/jobs", customer.token, jobBody())).json();

    vi.spyOn(console, "error").mockImplementation(() => undefined);
    t.payments.failRefunds = true; // the provider is down when the customer cancels
    expect((await call("POST", `/jobs/${job.id}/cancel`, customer.token)).json().status).toBe("CANCELLED");
    expect(t.uow.state.ledger.some((p) => p.kind === "REFUND")).toBe(true); // the books are right
    expect(t.uow.state.jobs.get(job.id)!.refundPending).toBe(true); // but the provider still has the money
    expect([...t.payments.payments.values()][0].status).toBe("SUCCEEDED");

    expect(await t.useCases.retryFailedRefunds.execute()).toBe(0); // still down: nothing completes, nothing is lost
    expect(t.uow.state.jobs.get(job.id)!.refundPending).toBe(true);

    t.payments.failRefunds = false; // provider is back
    expect(await t.useCases.retryFailedRefunds.execute()).toBe(1);
    expect(t.uow.state.jobs.get(job.id)!.refundPending).toBe(false);
    expect([...t.payments.payments.values()][0].status).toBe("REFUNDED");
    expect(await t.useCases.retryFailedRefunds.execute()).toBe(0); // and it is done only once
    vi.restoreAllMocks();
  });
});

describe("Favourite runners (/favourites)", () => {
  it("lets a customer favourite a runner who completed a job for them, list and remove", async () => {
    const { customer, runner } = await completedJob();
    expect((await call("GET", "/favourites", customer.token)).json().favourites).toEqual([]);
    expect((await call("POST", "/favourites", customer.token, { runnerId: runner.userId })).statusCode).toBe(200);
    expect((await call("POST", "/favourites", customer.token, { runnerId: runner.userId })).statusCode).toBe(200); // idempotent
    const list = (await call("GET", "/favourites", customer.token)).json().favourites;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ runnerId: runner.userId, tier: 2 });
    expect((await call("DELETE", `/favourites/${runner.userId}`, customer.token)).statusCode).toBe(200);
    expect((await call("GET", "/favourites", customer.token)).json().favourites).toEqual([]);
  });

  it("refuses runners the customer never worked with, and non-customers", async () => {
    const { customer, runner } = await completedJob();
    const stranger = await t.addRunner("+254711000002", { tier: 1, lat: 0, lng: 0 });
    const res = await call("POST", "/favourites", customer.token, { runnerId: stranger.userId });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("NOT_WORKED_WITH");
    expect((await call("GET", "/favourites", runner.token)).statusCode).toBe(403);
    expect((await call("GET", "/favourites")).statusCode).toBe(401);
  });
});

describe("Household circles (/circles)", () => {
  async function setup() {
    t = await createTestApp();
    const owner = await t.login("+254700000001", "CUSTOMER", "Wanjiku Kamau");
    const brother = await t.login("+254700000002", "CUSTOMER", "Brian Otieno");
    const runner = await t.addRunner("+254711000001", { tier: 1, lat: 0, lng: 0 });
    return { owner, brother, runner };
  }

  it("an owner creates a circle and adds a family member by phone; both see it", async () => {
    const { owner, brother } = await setup();
    const created = await call("POST", "/circles", owner.token, { name: "Kamau family" });
    expect(created.statusCode).toBe(201);
    const circle = created.json();
    expect(circle.members).toMatchObject([{ userId: owner.userId, relation: "me" }]);

    const added = await call("POST", `/circles/${circle.id}/members`, owner.token, { phone: "0700 000 002", relation: "brother" });
    expect(added.json().members).toHaveLength(2);
    expect(added.json().members[1]).toMatchObject({ name: "Brian Otieno", phone: "+254700000002", relation: "brother" });
    expect((await call("GET", "/circles", brother.token)).json().circles.map((c: { id: string }) => c.id)).toEqual([circle.id]);
  });

  it("rejects strangers, duplicates, non-owners, runners and unknown numbers", async () => {
    const { owner, brother, runner } = await setup();
    const circle = (await call("POST", "/circles", owner.token, { name: "Kamau family" })).json();
    const add = (token: string, phone: string) => call("POST", `/circles/${circle.id}/members`, token, { phone });

    expect((await add(owner.token, "0799999999")).json().error.code).toBe("NO_SUCH_CUSTOMER");
    expect((await add(owner.token, "+254711000001")).json().error.code).toBe("NO_SUCH_CUSTOMER"); // a runner is not a customer
    await add(owner.token, "+254700000002");
    expect((await add(owner.token, "+254700000002")).json().error.code).toBe("ALREADY_MEMBER");
    expect((await add(brother.token, "+254700000001")).statusCode).toBe(403); // only the owner adds people
    expect((await call("POST", "/circles", runner.token, { name: "Nope" })).statusCode).toBe(403);
    expect((await call("POST", "/circles", owner.token, { name: "x" })).statusCode).toBe(400);
  });

  it("the owner can remove anyone, a member can leave, and the owner cannot be removed", async () => {
    const { owner, brother } = await setup();
    const circle = (await call("POST", "/circles", owner.token, { name: "Kamau family" })).json();
    await call("POST", `/circles/${circle.id}/members`, owner.token, { phone: "+254700000002" });

    expect((await call("DELETE", `/circles/${circle.id}/members/${owner.userId}`, brother.token)).statusCode).toBe(403);
    expect((await call("DELETE", `/circles/${circle.id}/members/${owner.userId}`, owner.token)).json().error.code).toBe("OWNER_STAYS");
    const left = await call("DELETE", `/circles/${circle.id}/members/${brother.userId}`, brother.token); // leaving yourself
    expect(left.json().members.map((m: { userId: string }) => m.userId)).toEqual([owner.userId]);
    expect((await call("GET", "/circles", brother.token)).json().circles).toEqual([]);
  });
});

describe("DarajaPaymentProvider (sandbox skeleton, with a fake HTTP client)", () => {
  const cfg = { env: "sandbox" as const, consumerKey: "KEY", consumerSecret: "SECRET", shortCode: "174379", passkey: "PASSKEY", callbackUrl: "https://example.test/cb" };
  const reply = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => body });

  function provider(handler: (url: string, init?: { headers?: Record<string, string>; body?: string }) => unknown) {
    const http = vi.fn(async (url: string, init?: { headers?: Record<string, string>; body?: string }) => reply(handler(url, init)));
    return { http, daraja: new DarajaPaymentProvider(cfg, http, () => new Date("2026-03-01T09:05:07Z")) };
  }

  it("authenticates, sends an STK push in the format Daraja expects, and reports PENDING until the customer answers", async () => {
    const { http, daraja } = provider((url) =>
      url.includes("/oauth/") ? { access_token: "TOKEN", expires_in: "3599" } : { ResponseCode: "0", CheckoutRequestID: "ws_CO_123" },
    );
    const res = await daraja.requestPayment({ phone: "+254712345678", amountKes: 240, reference: "0b1f3c2e-aaaa-bbbb-cccc-1234567890ab" });
    expect(res).toEqual({ providerRef: "ws_CO_123", status: "PENDING" });

    const [authUrl, authInit] = http.mock.calls[0];
    expect(authUrl).toBe("https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials");
    expect(authInit?.headers?.Authorization).toBe(`Basic ${Buffer.from("KEY:SECRET").toString("base64")}`);

    const [pushUrl, pushInit] = http.mock.calls[1];
    expect(pushUrl).toBe("https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest");
    expect(pushInit?.headers?.Authorization).toBe("Bearer TOKEN");
    const body = JSON.parse(pushInit!.body!);
    expect(body).toMatchObject({ BusinessShortCode: "174379", Amount: 240, PhoneNumber: "254712345678", PartyA: "254712345678", PartyB: "174379", Timestamp: "20260301090507", CallBackURL: "https://example.test/cb" });
    expect(body.Password).toBe(Buffer.from("174379PASSKEY20260301090507").toString("base64"));
    expect(body.AccountReference).toHaveLength(12);
  });

  it("re-uses the access token, and maps query results to SUCCEEDED, FAILED or still PENDING", async () => {
    let result: Record<string, string> = { errorCode: "500.001.1001", errorMessage: "The transaction is being processed" };
    const { http, daraja } = provider((url) => (url.includes("/oauth/") ? { access_token: "TOKEN", expires_in: "3599" } : result));
    expect(await daraja.getStatus("ws_CO_123")).toBe("PENDING");
    result = { ResultCode: "0", ResultDesc: "success" };
    expect(await daraja.getStatus("ws_CO_123")).toBe("SUCCEEDED");
    result = { ResultCode: "1032", ResultDesc: "Request cancelled by user" };
    expect(await daraja.getStatus("ws_CO_123")).toBe("FAILED");
    expect(http.mock.calls.filter(([u]) => u.includes("/oauth/"))).toHaveLength(1); // one token for three calls
    expect(http.mock.calls[1][0]).toContain("/mpesa/stkpushquery/v1/query");
  });

  it("reports FAILED when Daraja rejects the push, and refuses to pretend it can refund", async () => {
    const { daraja } = provider((url) => (url.includes("/oauth/") ? { access_token: "T", expires_in: "3599" } : { ResponseCode: "1", errorMessage: "Invalid" }));
    expect((await daraja.requestPayment({ phone: "+254712345678", amountKes: 100, reference: "x" })).status).toBe("FAILED");
    await expect(daraja.refund("ws_CO_123", 100)).rejects.toThrow(/not implemented/);
  });

  it("fails clearly when the credentials are wrong", async () => {
    const http = vi.fn(async () => reply({}, false));
    await expect(new DarajaPaymentProvider(cfg, http).requestPayment({ phone: "+254712345678", amountKes: 100, reference: "x" })).rejects.toThrow(/authentication failed/);
  });

  it("is only selectable with all of its settings, and the mock stays the default", () => {
    const base = { DATABASE_URL: "x", JWT_SECRET: "0123456789abcdef" } as NodeJS.ProcessEnv;
    expect(loadConfig(base).PAYMENT_PROVIDER).toBe("mock");
    expect(() => loadConfig({ ...base, PAYMENT_PROVIDER: "daraja" })).toThrow(/DARAJA_CONSUMER_KEY is required/);
    const ok = loadConfig({ ...base, PAYMENT_PROVIDER: "daraja", DARAJA_CONSUMER_KEY: "k", DARAJA_CONSUMER_SECRET: "s", DARAJA_SHORT_CODE: "174379", DARAJA_PASSKEY: "p", DARAJA_CALLBACK_URL: "https://x.test/cb" });
    expect(ok.DARAJA_ENV).toBe("sandbox");
  });
});
