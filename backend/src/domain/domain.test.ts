import { describe, expect, it } from "vitest";
import { canRunnerTakeJob, computeTier, isHighValue } from "./tiers";
import { calculatePrice, quoteErrand } from "./pricing";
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
