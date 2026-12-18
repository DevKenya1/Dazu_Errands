import { describe, expect, it } from "vitest";
import {
  CreateJobBodySchema,
  JOB_STATUSES,
  JobStreamEventSchema,
  PhoneSchema,
  VerifyOtpBodySchema,
  normalizeKenyanPhone,
} from "./index";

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

describe("schemas", () => {
  it("PhoneSchema normalises or rejects", () => {
    expect(PhoneSchema.parse("0712 345 678")).toBe("+254712345678");
    expect(PhoneSchema.safeParse("hello").success).toBe(false);
  });

  it("VerifyOtpBody defaults role to CUSTOMER and refuses ADMIN", () => {
    expect(VerifyOtpBodySchema.parse({ phone: "0712345678", code: "123456" }).role).toBe("CUSTOMER");
    expect(VerifyOtpBodySchema.safeParse({ phone: "0712345678", code: "123456", role: "ADMIN" }).success).toBe(false);
    expect(VerifyOtpBodySchema.safeParse({ phone: "0712345678", code: "12" }).success).toBe(false);
  });

  it("CreateJobBody validates coordinates and defaults declared value to 0", () => {
    const addr = { lat: -1.28, lng: 36.81, landmark: "Kencom House" };
    const ok = CreateJobBodySchema.parse({ errandType: "PARCEL", description: "Docs", pickup: addr, dropoff: addr });
    expect(ok.declaredValueKes).toBe(0);
    expect(CreateJobBodySchema.safeParse({ errandType: "PARCEL", description: "Docs", pickup: { ...addr, lat: 95 }, dropoff: addr }).success).toBe(false);
    expect(CreateJobBodySchema.safeParse({ errandType: "TELEPORT", description: "Docs", pickup: addr, dropoff: addr }).success).toBe(false);
  });

  it("stream events are a discriminated union over the job states", () => {
    expect(JOB_STATUSES).toHaveLength(12);
    expect(JobStreamEventSchema.safeParse({ type: "job.status", jobId: "j", status: "ACCEPTED", action: "ACCEPT", at: "2026-01-01T00:00:00Z" }).success).toBe(true);
    expect(JobStreamEventSchema.safeParse({ type: "job.status", jobId: "j", status: "NOPE", action: "x", at: "x" }).success).toBe(false);
  });
});
