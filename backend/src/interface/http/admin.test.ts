import { afterEach, describe, expect, it } from "vitest";
import { WESTLANDS, createTestApp, jobBody, type TestApp } from "../../testing/testApp";

// API tests for the admin area: verification queue, runners, live jobs, panic alerts, complaints, demo reset.

let t: TestApp;
afterEach(async () => {
  await t.app.close();
});

const call = (method: "GET" | "POST" | "PUT", url: string, token?: string, payload?: unknown) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? t.auth(token) : undefined, payload: payload as object | undefined });

function upload(token: string, purpose: string) {
  const boundary = "----dazu" + Math.random().toString(16).slice(2);
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="purpose"\r\n\r\n${purpose}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="d.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9]),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return t.app.inject({ method: "POST", url: "/api/v1/uploads", headers: { ...t.auth(token), "content-type": `multipart/form-data; boundary=${boundary}` }, payload });
}

async function setup(options: { demoMode?: boolean } = {}) {
  t = await createTestApp(options);
  await t.insertUser({ id: "admin1", role: "ADMIN", name: "Dazu Admin", phone: "+254722000000" });
  const admin = await t.login("+254722000000");
  const customer = await t.login("+254700000001", "CUSTOMER", "Wanjiku Kamau");
  return { admin, customer };
}

/** A new runner who has submitted all four items. Returns their token and the queue ids by type. */
async function runnerWithDocs(name = "Peter Runner", phone = "+254711000009") {
  const runner = await t.login(phone, "RUNNER", name);
  for (const type of ["ID_CHECK", "SELFIE", "POLICE_CLEARANCE"]) {
    const f = (await upload(runner.token, type)).json();
    await call("POST", "/runners/me/verifications", runner.token, { type, fileId: f.id });
  }
  await call("POST", "/runners/me/verifications", runner.token, { type: "GUARANTOR", details: { name: "Mary Wanjiru", phone: "0733111222", relationship: "Aunt" } });
  return runner;
}

const queueIds = async (adminToken: string) => {
  const items = (await call("GET", "/admin/verifications", adminToken)).json().verifications as { id: string; type: string }[];
  return Object.fromEntries(items.map((v) => [v.type, v.id]));
};

describe("admin access", () => {
  it("every /admin route needs the admin role", async () => {
    const { customer } = await setup();
    const runner = await t.addRunner("+254711000001", { tier: 1, lat: 0, lng: 0 });
    for (const [method, url] of [["GET", "/admin/verifications"], ["GET", "/admin/runners"], ["GET", "/admin/jobs"], ["GET", "/admin/panic"], ["GET", "/admin/complaints"], ["POST", "/admin/demo/reset"]] as const) {
      expect((await call(method, url)).statusCode, `${url} anonymous`).toBe(401);
      expect((await call(method, url, customer.token)).statusCode, `${url} customer`).toBe(403);
      expect((await call(method, url, runner.token)).statusCode, `${url} runner`).toBe(403);
    }
  });
});

describe("ListPendingVerifications / ReviewVerification (the tier ladder)", () => {
  it("shows the queue with the runner's details and the document, and approving moves the runner up tier by tier", async () => {
    const { admin } = await setup();
    const runner = await runnerWithDocs();
    const queue = (await call("GET", "/admin/verifications", admin.token)).json().verifications;
    expect(queue).toHaveLength(4);
    expect(queue[0]).toMatchObject({ status: "PENDING", runner: { name: "Peter Runner", phone: "+254711000009", tier: 0 } });
    const id = await queueIds(admin.token);
    expect((await call("GET", `/files/${queue.find((v: { type: string }) => v.type === "ID_CHECK").fileId}`, admin.token)).statusCode).toBe(200); // admin can open the document

    const tierAfter = async (type: string) => (await call("POST", `/admin/verifications/${id[type]}/review`, admin.token, { decision: "APPROVED" })).json().tier;
    expect(await tierAfter("ID_CHECK")).toBe(0); // an ID alone is not enough
    expect(await tierAfter("SELFIE")).toBe(1);
    expect(await tierAfter("GUARANTOR")).toBe(2);
    expect(await tierAfter("POLICE_CLEARANCE")).toBe(3);
    expect((await call("GET", "/runners/me", runner.token)).json().tier).toBe(3);
    expect((await call("GET", "/admin/verifications", admin.token)).json().verifications).toEqual([]); // queue is empty
    expect(t.sms.sent.at(-1)).toMatchObject({ to: "+254711000009" });
    expect(t.sms.sent.at(-1)!.message).toContain("tier 3");
  });

  it("an approved runner can then go online and receive jobs", async () => {
    const { admin, customer } = await setup();
    const runner = await runnerWithDocs();
    expect((await call("PUT", "/runners/me/status", runner.token, { isOnline: true })).statusCode).toBe(409); // still tier 0
    const id = await queueIds(admin.token);
    await call("POST", `/admin/verifications/${id.ID_CHECK}/review`, admin.token, { decision: "APPROVED" });
    await call("POST", `/admin/verifications/${id.SELFIE}/review`, admin.token, { decision: "APPROVED" });
    expect((await call("PUT", "/runners/me/status", runner.token, { isOnline: true })).statusCode).toBe(200);
    await call("PUT", "/runners/me/location", runner.token, WESTLANDS);
    const job = (await call("POST", "/jobs", customer.token, jobBody())).json();
    expect(job).toMatchObject({ status: "OFFERED", offeredRunnerId: runner.userId });
  });

  it("a rejection records the reason, keeps the tier, and lets the runner resubmit", async () => {
    const { admin } = await setup();
    const runner = await runnerWithDocs();
    const id = await queueIds(admin.token);
    const res = await call("POST", `/admin/verifications/${id.ID_CHECK}/review`, admin.token, { decision: "REJECTED", notes: "Photo is blurry" });
    expect(res.json()).toMatchObject({ tier: 0, verification: { status: "REJECTED", notes: "Photo is blurry" } });
    expect(t.sms.sent.at(-1)!.message).toContain("Photo is blurry");

    const mine = (await call("GET", "/runners/me/verifications", runner.token)).json().verifications;
    expect(mine.find((v: { type: string }) => v.type === "ID_CHECK")).toMatchObject({ status: "REJECTED", notes: "Photo is blurry" });
    const again = (await upload(runner.token, "ID_CHECK")).json();
    expect((await call("POST", "/runners/me/verifications", runner.token, { type: "ID_CHECK", fileId: again.id })).statusCode).toBe(201);
    const mine2 = (await call("GET", "/runners/me/verifications", runner.token)).json().verifications;
    expect(mine2.find((v: { type: string }) => v.type === "ID_CHECK").status).toBe("PENDING"); // the newest one counts
  });

  it("the KYC check can fail an approval, and an item cannot be reviewed twice", async () => {
    const { admin } = await setup();
    await runnerWithDocs("FAIL Tester", "+254711000008"); // the mock KYC provider rejects names containing FAIL
    const id = await queueIds(admin.token);
    const res = (await call("POST", `/admin/verifications/${id.ID_CHECK}/review`, admin.token, { decision: "APPROVED" })).json();
    expect(res.verification.status).toBe("REJECTED");
    expect(res.verification.notes).toContain("Automatic check failed");
    const twice = await call("POST", `/admin/verifications/${id.ID_CHECK}/review`, admin.token, { decision: "APPROVED" });
    expect(twice.statusCode).toBe(409);
    expect(twice.json().error.code).toBe("ALREADY_REVIEWED");
    expect((await call("POST", "/admin/verifications/missing/review", admin.token, { decision: "APPROVED" })).statusCode).toBe(404);
  });
});

describe("ListRunners / ListAdminJobs (live map and disputes)", () => {
  it("lists runners with tier, status and location", async () => {
    const { admin } = await setup();
    await t.addRunner("+254711000001", { tier: 3, lat: WESTLANDS.lat, lng: WESTLANDS.lng });
    await t.addRunner("+254711000002", { tier: 1, lat: 0, lng: 0, online: false });
    const runners = (await call("GET", "/admin/runners", admin.token)).json().runners;
    expect(runners).toHaveLength(2);
    expect(runners.find((r: { phone: string }) => r.phone === "+254711000001")).toMatchObject({ tier: 3, isOnline: true, lastLocation: WESTLANDS });
    expect(runners.find((r: { phone: string }) => r.phone === "+254711000002")).toMatchObject({ isOnline: false });
  });

  it("shows active jobs with the runner's position, and a separate list of disputes", async () => {
    const { admin, customer } = await setup();
    const runner = await t.addRunner("+254711000001", { tier: 3, lat: WESTLANDS.lat, lng: WESTLANDS.lng });
    const done = (await call("POST", "/jobs", customer.token, jobBody({ description: "Finished errand" }))).json();
    await call("POST", `/jobs/${done.id}/cancel`, customer.token);
    const live = (await call("POST", "/jobs", customer.token, jobBody({ description: "Live errand" }))).json();
    await call("POST", `/jobs/${live.id}/accept`, runner.token);

    const active = (await call("GET", "/admin/jobs", admin.token)).json().jobs;
    expect(active.map((j: { id: string }) => j.id)).toEqual([live.id]); // the cancelled one is not "live"
    expect(active[0].runner).toMatchObject({ id: runner.userId, tier: 3, location: { lat: WESTLANDS.lat } });
    expect((await call("GET", "/admin/jobs?scope=all", admin.token)).json().jobs).toHaveLength(2);
    expect((await call("GET", "/admin/jobs?scope=disputed", admin.token)).json().jobs).toEqual([]);

    await call("POST", `/jobs/${live.id}/dispute`, customer.token, { reason: "Wrong item" });
    const disputed = (await call("GET", "/admin/jobs?scope=disputed", admin.token)).json().jobs;
    expect(disputed.map((j: { id: string }) => j.id)).toEqual([live.id]);
    expect((await call("POST", `/jobs/${live.id}/resolve-dispute`, admin.token, { outcome: "REFUND" })).json().status).toBe("CANCELLED");
    expect((await call("GET", "/admin/jobs?scope=disputed", admin.token)).json().jobs).toEqual([]);
    expect((await call("GET", "/admin/jobs?scope=bogus", admin.token)).statusCode).toBe(400);
  });
});

describe("Panic alerts (ListPanicAlerts, UpdatePanicAlert)", () => {
  it("shows open alerts with who and where, and lets an admin acknowledge then resolve them", async () => {
    const { admin, customer } = await setup();
    const runner = await t.addRunner("+254711000001", { tier: 1, lat: WESTLANDS.lat, lng: WESTLANDS.lng });
    const job = (await call("POST", "/jobs", customer.token, jobBody())).json();
    await call("POST", `/jobs/${job.id}/accept`, runner.token);
    const raised = (await call("POST", "/panic", customer.token, { jobId: job.id, location: WESTLANDS })).json();
    await call("POST", "/panic", runner.token, {});

    const open = (await call("GET", "/admin/panic", admin.token)).json().alerts;
    expect(open).toHaveLength(2);
    expect(open.find((a: { id: string }) => a.id === raised.id)).toMatchObject({ status: "ACTIVE", jobId: job.id, location: WESTLANDS, user: { name: "Wanjiku Kamau", role: "CUSTOMER", phone: "+254700000001" } });

    const ack = await call("POST", `/admin/panic/${raised.id}`, admin.token, { status: "ACKNOWLEDGED" });
    expect(ack.json()).toMatchObject({ status: "ACKNOWLEDGED" });
    expect(ack.json().acknowledgedAt).toBeTruthy();
    const res = await call("POST", `/admin/panic/${raised.id}`, admin.token, { status: "RESOLVED" });
    expect(res.json()).toMatchObject({ status: "RESOLVED" });
    expect(res.json().resolvedAt).toBeTruthy();

    expect((await call("GET", "/admin/panic", admin.token)).json().alerts).toHaveLength(1); // closed ones leave the open list
    expect((await call("GET", "/admin/panic?all=true", admin.token)).json().alerts).toHaveLength(2);
    expect((await call("GET", "/admin/panic?all=false", admin.token)).json().alerts).toHaveLength(1); // the text "false" really means false
    const again = await call("POST", `/admin/panic/${raised.id}`, admin.token, { status: "FALSE_ALARM" });
    expect(again.statusCode).toBe(409);
    expect((await call("POST", "/admin/panic/nope", admin.token, { status: "RESOLVED" })).statusCode).toBe(404);
    expect((await call("POST", `/admin/panic/${raised.id}`, admin.token, { status: "ACTIVE" })).statusCode).toBe(400);
  });
});

describe("Complaints (ListComplaints, ResolveComplaint)", () => {
  it("lists open complaints and lets an admin close them", async () => {
    const { admin, customer } = await setup();
    const runner = await t.addRunner("+254711000001", { tier: 1, lat: WESTLANDS.lat, lng: WESTLANDS.lng });
    const job = (await call("POST", "/jobs", customer.token, jobBody())).json();
    await call("POST", `/jobs/${job.id}/accept`, runner.token);
    await call("POST", `/jobs/${job.id}/complaints`, customer.token, { category: "LATE", description: "Very late" });

    const list = (await call("GET", "/admin/complaints", admin.token)).json().complaints;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ category: "LATE", status: "OPEN", filedByName: "Wanjiku Kamau", jobId: job.id });

    const done = await call("POST", `/admin/complaints/${list[0].id}/resolve`, admin.token, { status: "RESOLVED", resolution: "Spoke to the runner" });
    expect(done.json()).toMatchObject({ status: "RESOLVED", resolution: "Spoke to the runner" });
    expect((await call("GET", "/admin/complaints", admin.token)).json().complaints).toEqual([]);
    expect((await call("POST", `/admin/complaints/${list[0].id}/resolve`, admin.token, { status: "RESOLVED" })).statusCode).toBe(409);
  });
});

describe("ResetDemoData (POST /admin/demo/reset)", () => {
  it("wipes everything in demo mode", async () => {
    const { admin, customer } = await setup({ demoMode: true });
    await t.addRunner("+254711000001", { tier: 1, lat: WESTLANDS.lat, lng: WESTLANDS.lng });
    await call("POST", "/jobs", customer.token, jobBody());
    expect(t.uow.state.jobs.size).toBe(1);
    const res = await call("POST", "/admin/demo/reset", admin.token);
    expect(res.statusCode).toBe(200);
    expect(t.uow.state.jobs.size).toBe(0);
    expect(t.uow.state.users.size).toBe(0);
  });

  it("is refused when DEMO_MODE is off", async () => {
    const { admin, customer } = await setup({ demoMode: false });
    await t.addRunner("+254711000001", { tier: 1, lat: WESTLANDS.lat, lng: WESTLANDS.lng });
    await call("POST", "/jobs", customer.token, jobBody());
    const res = await call("POST", "/admin/demo/reset", admin.token);
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("DEMO_ONLY");
    expect(t.uow.state.jobs.size).toBe(1); // nothing was touched
  });
});
