import { afterEach, describe, expect, it } from "vitest";
import { escrowBalance } from "../../domain/ledger";
import { WESTLANDS, createTestApp, jobBody, type TestApp } from "../../testing/testApp";

// API tests for the customer flow: M-Pesa checkout, tracking link, rating, problems, photo proof.

let t: TestApp;
afterEach(async () => {
  await t.app.close();
});

const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token?: string, payload?: unknown) =>
  t.app.inject({ method, url: `/api/v1${url}`, headers: token ? t.auth(token) : undefined, payload: payload as object | undefined });

const CUSTOMER = "+254700000001";

async function setup(opts: { demoMode?: boolean; manualPayments?: boolean } = { demoMode: true, manualPayments: true }) {
  t = await createTestApp(opts);
  const customer = await t.login(CUSTOMER, "CUSTOMER", "Wanjiku Kamau");
  const runner = await t.addRunner("+254711000001", { tier: 3, lat: WESTLANDS.lat + 0.001, lng: WESTLANDS.lng });
  return { customer, runner };
}

/** Checkout + approve, giving back the created job. */
async function paidJob(customerToken: string, body = jobBody()) {
  const intent = (await call("POST", "/payments/checkout", customerToken, body)).json();
  const done = (await call("POST", `/payments/${intent.id}/demo-resolve`, customerToken, { outcome: "approve" })).json();
  return (await call("GET", `/jobs/${done.jobId}`, customerToken)).json();
}

function multipart(fields: Record<string, string>, file: { name: string; mime: string; bytes: Buffer }) {
  const boundary = "----dazutest" + Math.random().toString(16).slice(2);
  const parts: Buffer[] = Object.entries(fields).map(([k, v]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.mime}\r\n\r\n`), file.bytes, Buffer.from(`\r\n--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
const upload = (token: string, purpose: string, mime = "image/jpeg", bytes: Buffer = JPEG) => {
  const m = multipart({ purpose }, { name: "photo.jpg", mime, bytes });
  return t.app.inject({ method: "POST", url: "/api/v1/uploads", headers: { ...t.auth(token), ...m.headers }, payload: m.payload });
};

describe("M-Pesa checkout (StartCheckout, GetPaymentIntent, SimulatePayment)", () => {
  it("creates no job until the customer approves; approving creates it, holds the money and offers it", async () => {
    const { customer, runner } = await setup();
    const started = await call("POST", "/payments/checkout", customer.token, jobBody({ contents: "Laptop in a black bag" }));
    expect(started.statusCode).toBe(201);
    const intent = started.json();
    expect(intent).toMatchObject({ status: "PENDING", jobId: null, demo: true });
    expect(t.uow.state.jobs.size).toBe(0);
    expect(t.uow.state.ledger).toHaveLength(0);

    expect((await call("GET", `/payments/${intent.id}`, customer.token)).json().status).toBe("PENDING"); // still waiting

    const approved = (await call("POST", `/payments/${intent.id}/demo-resolve`, customer.token, { outcome: "approve" })).json();
    expect(approved.status).toBe("SUCCEEDED");
    expect(approved.jobId).toBeTruthy();

    const job = (await call("GET", `/jobs/${approved.jobId}`, customer.token)).json();
    expect(job).toMatchObject({ status: "OFFERED", offeredRunnerId: runner.userId, contents: "Laptop in a black bag", customerName: "Wanjiku Kamau" });
    expect(job.receiverPin).toMatch(/^\d{4}$/);
    expect(escrowBalance(t.uow.state.ledger)).toBe(job.priceKes);
    expect(job.priceKes).toBe(intent.amountKes);
  });

  it("never creates two jobs, however many times it is approved or polled", async () => {
    const { customer } = await setup();
    const intent = (await call("POST", "/payments/checkout", customer.token, jobBody())).json();
    await Promise.all([1, 2, 3].map(() => call("POST", `/payments/${intent.id}/demo-resolve`, customer.token, { outcome: "approve" })));
    await call("GET", `/payments/${intent.id}`, customer.token);
    expect(t.uow.state.jobs.size).toBe(1);
    expect(t.uow.state.ledger).toHaveLength(2);
  });

  it("a declined payment creates no job and says why", async () => {
    const { customer } = await setup();
    const intent = (await call("POST", "/payments/checkout", customer.token, jobBody())).json();
    const res = (await call("POST", `/payments/${intent.id}/demo-resolve`, customer.token, { outcome: "decline" })).json();
    expect(res).toMatchObject({ status: "FAILED", jobId: null });
    expect(res.failureReason).toBeTruthy();
    expect(t.uow.state.jobs.size).toBe(0);
    // approving afterwards does nothing: a failed payment stays failed
    expect((await call("POST", `/payments/${intent.id}/demo-resolve`, customer.token, { outcome: "approve" })).json().status).toBe("FAILED");
  });

  it("the demo panel is refused when DEMO_MODE is off, and payments then settle at once", async () => {
    const { customer } = await setup({ demoMode: false, manualPayments: false });
    const intent = (await call("POST", "/payments/checkout", customer.token, jobBody())).json();
    expect(intent).toMatchObject({ status: "SUCCEEDED", demo: false });
    expect(intent.jobId).toBeTruthy();
    const res = await call("POST", `/payments/${intent.id}/demo-resolve`, customer.token, { outcome: "approve" });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("DEMO_ONLY");
  });

  it("keeps payments private and customers-only", async () => {
    const { customer, runner } = await setup();
    const other = await t.login("+254700000002", "CUSTOMER", "Brian Otieno");
    const intent = (await call("POST", "/payments/checkout", customer.token, jobBody())).json();
    expect((await call("GET", `/payments/${intent.id}`, other.token)).statusCode).toBe(403);
    expect((await call("POST", `/payments/${intent.id}/demo-resolve`, other.token, { outcome: "approve" })).statusCode).toBe(403);
    expect((await call("POST", "/payments/checkout", runner.token, jobBody())).statusCode).toBe(403);
    expect((await call("POST", "/payments/checkout", undefined, jobBody())).statusCode).toBe(401);
    expect((await call("GET", "/payments/nope", customer.token)).statusCode).toBe(404);
  });

  it("refunds through the same provider when the job is cancelled", async () => {
    const { customer } = await setup();
    const job = await paidJob(customer.token);
    await call("POST", `/jobs/${job.id}/cancel`, customer.token);
    expect([...t.payments.payments.values()][0].status).toBe("REFUNDED");
    expect(escrowBalance(t.uow.state.ledger)).toBe(0);
  });
});

describe("job details for the tracking page", () => {
  it("shows the runner's name and tier once they accept, and photo proof", async () => {
    const { customer, runner } = await setup();
    const job = await paidJob(customer.token);
    expect(job.runner).toBeNull();
    await call("POST", `/jobs/${job.id}/accept`, runner.token);
    const after = (await call("GET", `/jobs/${job.id}`, customer.token)).json();
    expect(after.runner).toMatchObject({ id: runner.userId, tier: 3 });
    expect(after.runner.name).toContain("Runner");
    expect(after.photos).toEqual([]);
  });
});

describe("tracking link for a trusted contact (CreateTrackingLink, GetPublicTracking, RevokeTrackingLink)", () => {
  it("gives a read-only view without login, hides private details, and shows the runner only while active", async () => {
    const { customer, runner } = await setup();
    const job = await paidJob(customer.token);
    const link = (await call("POST", `/jobs/${job.id}/share`, customer.token)).json();
    expect(link.path).toBe(`/track/${link.token}`);
    expect((await call("POST", `/jobs/${job.id}/share`, customer.token)).json().token).toBe(link.token); // one link per job

    let view = await call("GET", `/public/track/${link.token}`); // no Authorization header
    expect(view.statusCode).toBe(200);
    expect(view.json()).toMatchObject({ status: "OFFERED", customerFirstName: "Wanjiku", pickupLandmark: "Opposite Sarit Centre", runner: null, runnerLocation: null });

    await call("POST", `/jobs/${job.id}/accept`, runner.token);
    await call("PUT", "/runners/me/location", runner.token, { lat: -1.27, lng: 36.81 });
    view = await call("GET", `/public/track/${link.token}`);
    expect(view.json().runner).toMatchObject({ tier: 3 });
    expect(view.json().runnerLocation).toMatchObject({ lat: -1.27, lng: 36.81 });
    expect(view.json().timeline.map((e: { status: string }) => e.status)).toEqual(["REQUESTED", "OFFERED", "ACCEPTED"]);

    const text = view.body;
    expect(text).not.toContain(job.receiverPin ? `"receiverPin"` : "x"); // no PIN field
    expect(text).not.toMatch(/priceKes|receiverPhone|phone|0711000111|0722000222/i); // no price, no phone numbers
    expect(text).not.toContain("Wanjiku Kamau"); // first name only
  });

  it("stops working when revoked or after it expires, and only the customer can create or revoke it", async () => {
    const { customer, runner } = await setup();
    const job = await paidJob(customer.token);
    const other = await t.login("+254700000002", "CUSTOMER", "Brian Otieno");
    expect((await call("POST", `/jobs/${job.id}/share`, other.token)).statusCode).toBe(403);
    expect((await call("POST", `/jobs/${job.id}/share`, runner.token)).statusCode).toBe(403);

    const link = (await call("POST", `/jobs/${job.id}/share`, customer.token)).json();
    expect((await call("DELETE", `/jobs/${job.id}/share`, other.token)).statusCode).toBe(403);
    expect((await call("DELETE", `/jobs/${job.id}/share`, customer.token)).statusCode).toBe(200);
    const gone = await call("GET", `/public/track/${link.token}`);
    expect(gone.statusCode).toBe(404);
    expect(gone.json().error.code).toBe("LINK_INVALID");

    const fresh = (await call("POST", `/jobs/${job.id}/share`, customer.token)).json(); // a new link can be made
    expect(fresh.token).not.toBe(link.token);
    t.clock.advance(4 * 24 * 3600 * 1000);
    expect((await call("GET", `/public/track/${fresh.token}`)).statusCode).toBe(404); // expired after 3 days
    expect((await call("GET", "/public/track/not-a-real-token-123")).statusCode).toBe(404);
  });
});

describe("RateJob (POST /jobs/:id/rating)", () => {
  async function completedJob() {
    const s = await setup();
    const job = await paidJob(s.customer.token);
    await call("POST", `/jobs/${job.id}/accept`, s.runner.token);
    for (const action of ["ARRIVE_PICKUP", "CONFIRM_PICKUP", "START_TRANSIT", "ARRIVE_DROPOFF"]) await call("POST", `/jobs/${job.id}/advance`, s.runner.token, { action });
    await call("POST", `/jobs/${job.id}/deliver`, s.runner.token, { pin: job.receiverPin });
    await call("POST", `/jobs/${job.id}/complete`, s.customer.token);
    return { ...s, job };
  }

  it("records one rating after completion and shows it on the job", async () => {
    const { customer, job } = await completedJob();
    expect((await call("POST", `/jobs/${job.id}/rating`, customer.token, { stars: 5, comment: "Fast and polite" })).statusCode).toBe(201);
    expect((await call("GET", `/jobs/${job.id}`, customer.token)).json().rating).toEqual({ stars: 5, comment: "Fast and polite" });
    const again = await call("POST", `/jobs/${job.id}/rating`, customer.token, { stars: 1 });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe("ALREADY_RATED");
  });

  it("is refused before completion, for bad stars, and for other people", async () => {
    const { runner, customer, job } = await completedJob();
    expect((await call("POST", `/jobs/${job.id}/rating`, customer.token, { stars: 6 })).statusCode).toBe(400);
    expect((await call("POST", `/jobs/${job.id}/rating`, runner.token, { stars: 5 })).statusCode).toBe(403);
    const other = await t.login("+254700000002", "CUSTOMER", "Brian Otieno");
    expect((await call("POST", `/jobs/${job.id}/rating`, other.token, { stars: 5 })).statusCode).toBe(403);

    const open = await paidJob(customer.token);
    const early = await call("POST", `/jobs/${open.id}/rating`, customer.token, { stars: 5 });
    expect(early.statusCode).toBe(409);
    expect(early.json().error.code).toBe("NOT_COMPLETED");
  });
});

describe("FileComplaint (POST /jobs/:id/complaints)", () => {
  it("files a report without touching the payment", async () => {
    const { customer } = await setup();
    const job = await paidJob(customer.token);
    const res = await call("POST", `/jobs/${job.id}/complaints`, customer.token, { category: "LATE", description: "Runner is very late" });
    expect(res.statusCode).toBe(201);
    expect([...t.uow.state.complaints.values()][0]).toMatchObject({ jobId: job.id, category: "LATE", status: "OPEN", filedById: customer.userId });
    expect((await call("GET", `/jobs/${job.id}`, customer.token)).json().status).toBe("OFFERED");
  });

  it("can also hold the payment (dispute) when the job is under way, and refuses cleanly when it is not", async () => {
    const { customer, runner } = await setup();
    const early = await paidJob(customer.token);
    const refused = await call("POST", `/jobs/${early.id}/complaints`, customer.token, { category: "OTHER", description: "Something is wrong", holdPayment: true });
    expect(refused.statusCode).toBe(409); // cannot dispute a job that has not been accepted
    expect(t.uow.state.complaints.size).toBe(0); // and nothing was filed

    await call("POST", `/jobs/${early.id}/accept`, runner.token);
    const ok = await call("POST", `/jobs/${early.id}/complaints`, customer.token, { category: "RUDE_OR_UNSAFE", description: "I felt unsafe", holdPayment: true });
    expect(ok.statusCode).toBe(201);
    expect((await call("GET", `/jobs/${early.id}`, customer.token)).json().status).toBe("DISPUTED");
  });

  it("lets the runner report too, and nobody else", async () => {
    const { customer, runner } = await setup();
    const job = await paidJob(customer.token);
    await call("POST", `/jobs/${job.id}/accept`, runner.token);
    expect((await call("POST", `/jobs/${job.id}/complaints`, runner.token, { category: "OTHER", description: "Receiver was abusive" })).statusCode).toBe(201);
    const other = await t.login("+254700000002", "CUSTOMER", "Brian Otieno");
    expect((await call("POST", `/jobs/${job.id}/complaints`, other.token, { category: "OTHER", description: "Not mine" })).statusCode).toBe(403);
    expect((await call("POST", `/jobs/${job.id}/complaints`, customer.token, { category: "NOPE", description: "x y z" })).statusCode).toBe(400);
  });
});

describe("Uploads and photo proof (UploadFile, GetFile, AttachJobPhoto)", () => {
  it("runner uploads a photo, attaches it at pickup, and the customer can see it", async () => {
    const { customer, runner } = await setup();
    const job = await paidJob(customer.token);
    await call("POST", `/jobs/${job.id}/accept`, runner.token);

    const up = await upload(runner.token, "PICKUP_PHOTO");
    expect(up.statusCode).toBe(201);
    const file = up.json();
    expect(file).toMatchObject({ purpose: "PICKUP_PHOTO", mime: "image/jpeg", sizeBytes: JPEG.length });

    const attached = await call("POST", `/jobs/${job.id}/photos`, runner.token, { kind: "PICKUP", fileId: file.id });
    expect(attached.statusCode).toBe(201);
    expect((await call("GET", `/jobs/${job.id}`, customer.token)).json().photos).toMatchObject([{ kind: "PICKUP", fileId: file.id }]);

    const download = await t.app.inject({ method: "GET", url: `/api/v1/files/${file.id}`, headers: t.auth(customer.token) });
    expect(download.statusCode).toBe(200);
    expect(download.headers["content-type"]).toBe("image/jpeg");
    expect(Buffer.from(download.rawPayload).equals(JPEG)).toBe(true);
  });

  it("keeps files private to their owner, an admin, and the people on the job", async () => {
    const { customer, runner } = await setup();
    const job = await paidJob(customer.token);
    await call("POST", `/jobs/${job.id}/accept`, runner.token);
    const doc = (await upload(runner.token, "ID_CHECK")).json(); // a document, not attached to any job
    const photo = (await upload(runner.token, "PICKUP_PHOTO")).json();
    await call("POST", `/jobs/${job.id}/photos`, runner.token, { kind: "PICKUP", fileId: photo.id });
    await t.insertUser({ id: "admin1", role: "ADMIN", name: "Dazu Admin", phone: "+254722000000" });
    const admin = await t.login("+254722000000");
    const other = await t.login("+254700000002", "CUSTOMER", "Brian Otieno");
    const get = (id: string, token: string) => call("GET", `/files/${id}`, token).then((r) => r.statusCode);

    expect(await get(doc.id, runner.token)).toBe(200);
    expect(await get(doc.id, admin.token)).toBe(200);
    expect(await get(doc.id, customer.token)).toBe(403); // a customer must not see a runner's ID document
    expect(await get(photo.id, customer.token)).toBe(200); // but can see the photo proof on their own job
    expect(await get(photo.id, other.token)).toBe(403);
    expect((await call("GET", `/files/${photo.id}`)).statusCode).toBe(401);
    expect(await get("missing", admin.token)).toBe(404);
  });

  it("validates uploads: type, emptiness, owner and the step of the job", async () => {
    const { customer, runner } = await setup();
    const job = await paidJob(customer.token);
    expect((await upload(customer.token, "PICKUP_PHOTO")).statusCode).toBe(403); // customers do not upload
    expect((await upload(runner.token, "PICKUP_PHOTO", "text/html")).statusCode).toBe(400);
    expect((await upload(runner.token, "PICKUP_PHOTO", "image/jpeg", Buffer.alloc(0))).statusCode).toBe(400);
    expect((await upload(runner.token, "PICKUP_PHOTO", "application/pdf")).statusCode).toBe(400); // proof must be a photo
    expect((await upload(runner.token, "NOT_A_PURPOSE")).statusCode).toBe(400);

    const file = (await upload(runner.token, "PICKUP_PHOTO")).json();
    // not the runner's job yet (only offered)
    expect((await call("POST", `/jobs/${job.id}/photos`, runner.token, { kind: "PICKUP", fileId: file.id })).statusCode).toBe(403);
    await call("POST", `/jobs/${job.id}/accept`, runner.token);
    // wrong kind for this step
    const wrong = await call("POST", `/jobs/${job.id}/photos`, runner.token, { kind: "DROPOFF", fileId: file.id });
    expect(wrong.statusCode).toBe(409);
    // purpose and kind must match
    const dropFile = (await upload(runner.token, "DROPOFF_PHOTO")).json();
    expect((await call("POST", `/jobs/${job.id}/photos`, runner.token, { kind: "PICKUP", fileId: dropFile.id })).statusCode).toBe(400);
  });
});
