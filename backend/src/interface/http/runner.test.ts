import { afterEach, describe, expect, it } from "vitest";
import { WESTLANDS, createTestApp, jobBody, type TestApp } from "../../testing/testApp";

// API tests for the runner side: onboarding documents, verification status, earnings.

let t: TestApp;
afterEach(async () => {
  await t.app.close();
});

const call = (method: "GET" | "POST" | "PUT", url: string, token?: string, payload?: unknown) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? t.auth(token) : undefined, payload: payload as object | undefined });

function upload(token: string, purpose: string, mime = "image/jpeg") {
  const boundary = "----dazu" + Math.random().toString(16).slice(2);
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="purpose"\r\n\r\n${purpose}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="doc"\r\nContent-Type: ${mime}\r\n\r\n`),
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return t.app.inject({ method: "POST", url: "/api/v1/uploads", headers: { ...t.auth(token), "content-type": `multipart/form-data; boundary=${boundary}` }, payload });
}

describe("SubmitVerification / ListMyVerifications (/runners/me/verifications)", () => {
  it("a new runner submits ID, selfie, police clearance and guarantor, and sees them as pending", async () => {
    t = await createTestApp();
    const runner = await t.login("+254711000009", "RUNNER", "New Runner");
    expect((await call("GET", "/runners/me/verifications", runner.token)).json().verifications).toEqual([]);

    for (const type of ["ID_CHECK", "SELFIE", "POLICE_CLEARANCE"]) {
      const file = (await upload(runner.token, type)).json();
      const res = await call("POST", "/runners/me/verifications", runner.token, { type, fileId: file.id });
      expect(res.statusCode, type).toBe(201);
      expect(res.json()).toMatchObject({ type, status: "PENDING", fileId: file.id });
    }
    const g = await call("POST", "/runners/me/verifications", runner.token, { type: "GUARANTOR", details: { name: "Mary Wanjiru", phone: "0733111222", relationship: "Aunt" } });
    expect(g.statusCode).toBe(201);
    expect(g.json().details).toEqual({ name: "Mary Wanjiru", phone: "+254733111222", relationship: "Aunt" });

    const list = (await call("GET", "/runners/me/verifications", runner.token)).json().verifications;
    expect(list.map((v: { type: string }) => v.type).sort()).toEqual(["GUARANTOR", "ID_CHECK", "POLICE_CLEARANCE", "SELFIE"]);
    expect(list.every((v: { status: string }) => v.status === "PENDING")).toBe(true);
    // submitting does not change the tier: only an admin's approval does
    expect((await call("GET", "/runners/me", runner.token)).json().tier).toBe(0);
  });

  it("rejects a missing file, someone else's file, the wrong kind of file, and a second submission while one is pending", async () => {
    t = await createTestApp();
    const runner = await t.login("+254711000009", "RUNNER", "New Runner");
    const other = await t.login("+254711000010", "RUNNER", "Other Runner");

    expect((await call("POST", "/runners/me/verifications", runner.token, { type: "ID_CHECK" })).statusCode).toBe(400);
    expect((await call("POST", "/runners/me/verifications", runner.token, { type: "GUARANTOR" })).statusCode).toBe(400);
    expect((await call("POST", "/runners/me/verifications", runner.token, { type: "ID_CHECK", fileId: "nope" })).json().error.code).toBe("BAD_FILE");

    const theirs = (await upload(other.token, "ID_CHECK")).json();
    expect((await call("POST", "/runners/me/verifications", runner.token, { type: "ID_CHECK", fileId: theirs.id })).json().error.code).toBe("BAD_FILE");

    const selfie = (await upload(runner.token, "SELFIE")).json();
    expect((await call("POST", "/runners/me/verifications", runner.token, { type: "ID_CHECK", fileId: selfie.id })).json().error.code).toBe("BAD_FILE"); // a selfie is not an ID

    const id = (await upload(runner.token, "ID_CHECK")).json();
    expect((await call("POST", "/runners/me/verifications", runner.token, { type: "ID_CHECK", fileId: id.id })).statusCode).toBe(201);
    const again = await call("POST", "/runners/me/verifications", runner.token, { type: "ID_CHECK", fileId: id.id });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe("ALREADY_SUBMITTED");
  });

  it("is for runners only", async () => {
    t = await createTestApp();
    const customer = await t.login("+254700000001", "CUSTOMER", "Wanjiku Kamau");
    expect((await call("GET", "/runners/me/verifications", customer.token)).statusCode).toBe(403);
    expect((await call("POST", "/runners/me/verifications", customer.token, { type: "ID_CHECK", fileId: "x" })).statusCode).toBe(403);
    expect((await call("GET", "/runners/me/verifications")).statusCode).toBe(401);
  });
});

describe("GetEarnings (GET /runners/me/earnings)", () => {
  it("starts at zero, then shows what the runner was paid after a customer confirms delivery", async () => {
    t = await createTestApp();
    const customer = await t.login("+254700000001", "CUSTOMER", "Wanjiku Kamau");
    const runner = await t.addRunner("+254711000001", { tier: 1, lat: WESTLANDS.lat, lng: WESTLANDS.lng });
    expect((await call("GET", "/runners/me/earnings", runner.token)).json()).toEqual({ totalKes: 0, completedJobs: 0, items: [] });

    const job = (await call("POST", "/jobs", customer.token, jobBody({ description: "Documents to CBD" }))).json();
    await call("POST", `/jobs/${job.id}/accept`, runner.token);
    for (const action of ["ARRIVE_PICKUP", "CONFIRM_PICKUP", "START_TRANSIT", "ARRIVE_DROPOFF"]) await call("POST", `/jobs/${job.id}/advance`, runner.token, { action });
    await call("POST", `/jobs/${job.id}/deliver`, runner.token, { pin: job.receiverPin });
    // delivered but not confirmed: nothing paid yet
    expect((await call("GET", "/runners/me/earnings", runner.token)).json().totalKes).toBe(0);
    await call("POST", `/jobs/${job.id}/complete`, customer.token);

    const stored = t.uow.state.jobs.get(job.id)!;
    const earnings = (await call("GET", "/runners/me/earnings", runner.token)).json();
    expect(earnings.totalKes).toBe(stored.priceKes - stored.platformFeeKes);
    expect(earnings).toMatchObject({ completedJobs: 1, items: [{ jobId: job.id, description: "Documents to CBD" }] });
    expect((await call("GET", "/runners/me/earnings", customer.token)).statusCode).toBe(403);
  });
});
