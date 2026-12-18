import { describe, expect, it } from "vitest";
import { $Enums } from "@prisma/client";
import { ACTOR_ROLES, ERRAND_TYPES, JOB_STATUSES, ROLES, VERIFICATION_TYPES } from "./types";
import { canRunnerTakeJob, computeTier, isHighValue } from "./tiers";
import { calculatePrice, quoteErrand } from "../pricing";
import { normalizeKenyanPhone } from "../phone";
import {
  MockKycProvider,
  MockPaymentProvider,
  MockSmsProvider,
  MockWhatsAppProvider,
  createMockProviders,
} from "../adapters";

describe("domain constants match Prisma enums", () => {
  const sorted = (a: readonly string[]) => [...a].sort();
  it("JobStatus", () => expect(sorted(JOB_STATUSES)).toEqual(sorted(Object.values($Enums.JobStatus))));
  it("Role", () => expect(sorted(ROLES)).toEqual(sorted(Object.values($Enums.Role))));
  it("ActorRole", () => expect(sorted(ACTOR_ROLES)).toEqual(sorted(Object.values($Enums.ActorRole))));
  it("ErrandType", () => expect(sorted(ERRAND_TYPES)).toEqual(sorted(Object.values($Enums.ErrandType))));
  it("VerificationType", () =>
    expect(sorted(VERIFICATION_TYPES)).toEqual(sorted(Object.values($Enums.VerificationType))));
});

describe("verification tiers", () => {
  it("computes tier from approved verifications", () => {
    expect(computeTier([])).toBe(0);
    expect(computeTier(["ID_CHECK"])).toBe(0);
    expect(computeTier(["SELFIE", "GUARANTOR"])).toBe(0);
    expect(computeTier(["ID_CHECK", "SELFIE"])).toBe(1);
    expect(computeTier(["ID_CHECK", "SELFIE", "GUARANTOR"])).toBe(2);
    expect(computeTier(["ID_CHECK", "SELFIE", "POLICE_CLEARANCE"])).toBe(1); // clearance without guarantor stays tier 1
    expect(computeTier(["ID_CHECK", "SELFIE", "GUARANTOR", "POLICE_CLEARANCE"])).toBe(3);
  });

  it("high-value rule", () => {
    expect(isHighValue(9_999)).toBe(false);
    expect(isHighValue(10_000)).toBe(true);
    expect([0, 1, 2, 3].map((t) => canRunnerTakeJob(t, 5_000))).toEqual([false, true, true, true]);
    expect([0, 1, 2, 3].map((t) => canRunnerTakeJob(t, 50_000))).toEqual([false, false, false, true]);
  });
});

describe("pricing", () => {
  it("base + per-km by errand type, rounded up to the next KES 10", () => {
    expect(calculatePrice(0, "PARCEL").priceKes).toBe(150);
    expect(calculatePrice(5, "PARCEL").priceKes).toBe(300); // 150 + 5*30
    expect(calculatePrice(5, "BUY_AND_DELIVER").priceKes).toBe(430); // 250 + 175 = 425 -> 430
    expect(calculatePrice(2.5, "QUEUE_PAPERWORK").priceKes).toBe(480); // 400 + 75 = 475 -> 480
    expect(calculatePrice(1, "PICKUP_POINT").priceKes).toBe(230);
  });

  it("queue paperwork costs more than a parcel over the same distance", () => {
    expect(calculatePrice(3, "QUEUE_PAPERWORK").priceKes).toBeGreaterThan(calculatePrice(3, "PARCEL").priceKes);
  });

  it("quote splits price into platform fee and runner earnings that add up", () => {
    const q = quoteErrand("PARCEL", { lat: -1.2676, lng: 36.8108 }, { lat: -1.2864, lng: 36.8172 });
    expect(q.distanceKm).toBeGreaterThan(2.5);
    expect(q.priceKes % 10).toBe(0);
    expect(q.platformFeeKes + q.runnerEarningsKes).toBe(q.priceKes);
    expect(q.platformFeeKes).toBe(Math.round(q.priceKes * 0.15));
  });
});

describe("normalizeKenyanPhone", () => {
  it("accepts the common formats", () => {
    for (const p of ["0712345678", "+254712345678", "254712345678", "0712 345 678", "0112345678"]) {
      expect(normalizeKenyanPhone(p), p).toMatch(/^\+254[71]\d{8}$/);
    }
    expect(normalizeKenyanPhone("0712345678")).toBe("+254712345678");
  });
  it("rejects anything else", () => {
    for (const p of ["", "12345", "+255712345678", "0212345678", "07123456789", "abc"]) {
      expect(normalizeKenyanPhone(p), p).toBeNull();
    }
  });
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

  it("createMockProviders wires all four", () => {
    expect(Object.keys(createMockProviders()).sort()).toEqual(["kyc", "payments", "sms", "whatsapp"]);
  });
});
