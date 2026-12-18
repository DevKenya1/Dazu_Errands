import { describe, expect, it } from "vitest";
import { $Enums } from "@prisma/client";
import { ACTOR_ROLES, ERRAND_TYPES, JOB_STATUSES, ROLES, VERIFICATION_TYPES } from "@dazu/shared";
import { MockKycProvider, MockPaymentProvider, MockSmsProvider, MockWhatsAppProvider } from "./adapters/mocks";
import { MpesaPaymentProvider } from "./adapters/mpesa";
import { loadConfig } from "./config";
import { InMemoryEventBus, JwtTokenService } from "./services";

describe("shared enums match the Prisma schema", () => {
  const sorted = (a: readonly string[]) => [...a].sort();
  it("JobStatus", () => expect(sorted(JOB_STATUSES)).toEqual(sorted(Object.values($Enums.JobStatus))));
  it("Role", () => expect(sorted(ROLES)).toEqual(sorted(Object.values($Enums.Role))));
  it("ActorRole", () => expect(sorted(ACTOR_ROLES)).toEqual(sorted(Object.values($Enums.ActorRole))));
  it("ErrandType", () => expect(sorted(ERRAND_TYPES)).toEqual(sorted(Object.values($Enums.ErrandType))));
  it("VerificationType", () => expect(sorted(VERIFICATION_TYPES)).toEqual(sorted(Object.values($Enums.VerificationType))));
});

describe("mock adapters", () => {
  it("payment: request, status, refund", async () => {
    const pay = new MockPaymentProvider();
    const r = await pay.requestPayment({ phone: "+254712345678", amountKes: 300, reference: "job1" });
    expect(r.status).toBe("SUCCEEDED");
    expect(await pay.getStatus(r.providerRef)).toBe("SUCCEEDED");
    expect((await pay.refund(r.providerRef, 300)).status).toBe("REFUNDED");
    await expect(pay.refund(r.providerRef, 300)).rejects.toThrow(); // cannot refund twice
    pay.failNext = true;
    expect((await pay.requestPayment({ phone: "+254712345678", amountKes: 100, reference: "x" })).status).toBe("FAILED");
  });

  it("sms and whatsapp record what was sent", async () => {
    const sms = new MockSmsProvider();
    const wa = new MockWhatsAppProvider();
    await sms.send("+254712345678", "Your delivery PIN is 4821");
    await wa.sendText("+254712345678", "Runner on the way");
    await wa.sendTemplate("+254712345678", "job_update", { status: "PICKED_UP" });
    expect(sms.sent).toHaveLength(1);
    expect(wa.sent.map((m) => m.template ?? m.text)).toEqual(["Runner on the way", "job_update"]);
  });

  it("kyc passes by default and fails on demand", async () => {
    const kyc = new MockKycProvider();
    expect((await kyc.verifyNationalId("12345678", "Wanjiku Kamau")).passed).toBe(true);
    expect((await kyc.verifyNationalId("FAIL123", "Someone")).passed).toBe(false);
    expect((await kyc.checkPoliceClearance("CERT-1")).passed).toBe(true);
  });

  it("the M-Pesa adapter is an honest stub", async () => {
    const mpesa = new MpesaPaymentProvider({ consumerKey: "", consumerSecret: "", shortCode: "", passkey: "", callbackUrl: "" });
    await expect(mpesa.requestPayment({ phone: "+254712345678", amountKes: 1, reference: "x" })).rejects.toThrow(/not implemented/);
  });
});

describe("JwtTokenService", () => {
  const svc = new JwtTokenService("a-test-secret-that-is-long-enough");
  it("round-trips claims", () => {
    expect(svc.verify(svc.sign({ userId: "u1", role: "RUNNER" }))).toEqual({ userId: "u1", role: "RUNNER" });
  });
  it("rejects garbage, wrong secrets and expired tokens", () => {
    expect(svc.verify("nope")).toBeNull();
    expect(new JwtTokenService("another-secret-that-is-long-enough").verify(svc.sign({ userId: "u1", role: "ADMIN" }))).toBeNull();
    expect(new JwtTokenService("a-test-secret-that-is-long-enough", -10).verify(new JwtTokenService("a-test-secret-that-is-long-enough", -10).sign({ userId: "u", role: "ADMIN" }))).toBeNull();
  });
});

describe("InMemoryEventBus", () => {
  it("delivers to subscribers of a topic until they unsubscribe", () => {
    const bus = new InMemoryEventBus();
    const got: unknown[] = [];
    const off = bus.subscribe("t", (e) => got.push(e));
    bus.publish("t", 1);
    bus.publish("other", 2);
    off();
    bus.publish("t", 3);
    expect(got).toEqual([1]);
  });
});

describe("loadConfig", () => {
  it("applies defaults and validates", () => {
    const c = loadConfig({ DATABASE_URL: "postgresql://x", JWT_SECRET: "0123456789abcdef" } as NodeJS.ProcessEnv);
    expect(c.PORT).toBe(4000);
    expect(c.PAYMENT_PROVIDER).toBe("mock");
    expect(() => loadConfig({ DATABASE_URL: "x", JWT_SECRET: "short" } as NodeJS.ProcessEnv)).toThrow(/JWT_SECRET/);
  });
});
