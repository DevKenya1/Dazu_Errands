import { describe, expect, it } from "vitest";
import {
  LedgerError,
  assertBalanced,
  buildHold,
  buildRefund,
  buildRelease,
  escrowBalance,
  isBalanced,
  type Posting,
} from "./ledger";

const job = { jobId: "j1", customerId: "c1", runnerId: "r1", priceKes: 500, platformFeeKes: 75 };

const sum = (ps: Posting[], direction: "DEBIT" | "CREDIT") =>
  ps.filter((p) => p.direction === direction).reduce((s, p) => s + p.amountKes, 0);

describe("assertBalanced", () => {
  it("accepts equal debits and credits", () => {
    expect(() =>
      assertBalanced([
        { direction: "DEBIT", amountKes: 100 },
        { direction: "CREDIT", amountKes: 60 },
        { direction: "CREDIT", amountKes: 40 },
      ]),
    ).not.toThrow();
  });

  it("rejects unbalanced, single-entry, zero, negative and fractional amounts", () => {
    expect(isBalanced([{ direction: "DEBIT", amountKes: 100 }, { direction: "CREDIT", amountKes: 99 }])).toBe(false);
    expect(isBalanced([{ direction: "DEBIT", amountKes: 100 }])).toBe(false);
    expect(isBalanced([{ direction: "DEBIT", amountKes: 0 }, { direction: "CREDIT", amountKes: 0 }])).toBe(false);
    expect(isBalanced([{ direction: "DEBIT", amountKes: -5 }, { direction: "CREDIT", amountKes: -5 }])).toBe(false);
    expect(isBalanced([{ direction: "DEBIT", amountKes: 10.5 }, { direction: "CREDIT", amountKes: 10.5 }])).toBe(false);
  });
});

describe("hold", () => {
  const hold = buildHold(job);

  it("debits cash and credits escrow for the full price, balanced", () => {
    expect(isBalanced(hold)).toBe(true);
    expect(hold).toHaveLength(2);
    expect(hold.find((p) => p.account === "ESCROW")).toMatchObject({ direction: "CREDIT", amountKes: 500 });
    expect(hold.find((p) => p.account === "CASH")).toMatchObject({ direction: "DEBIT", amountKes: 500 });
    expect(new Set(hold.map((p) => p.transactionId)).size).toBe(1);
  });

  it("rejects a zero price", () => {
    expect(() => buildHold({ ...job, priceKes: 0 })).toThrow(LedgerError);
  });
});

describe("release on COMPLETED", () => {
  const release = buildRelease(job, 500);

  it("empties escrow, pays the runner price minus fee, and books the fee", () => {
    expect(isBalanced(release)).toBe(true);
    expect(sum(release, "DEBIT")).toBe(500);
    expect(release.find((p) => p.account === "RUNNER_EARNINGS")).toMatchObject({ amountKes: 425, userId: "r1" });
    expect(release.find((p) => p.account === "PLATFORM_REVENUE")).toMatchObject({ amountKes: 75 });
    expect(escrowBalance([...buildHold(job), ...release])).toBe(0);
  });

  it("works with a zero platform fee", () => {
    const r = buildRelease({ ...job, platformFeeKes: 0 }, 500);
    expect(r).toHaveLength(2);
    expect(isBalanced(r)).toBe(true);
  });

  it("cannot release when escrow is empty or short, or when there is no runner", () => {
    expect(() => buildRelease(job, 0)).toThrow(LedgerError);
    expect(() => buildRelease(job, 400)).toThrow(LedgerError);
    expect(() => buildRelease({ ...job, runnerId: null }, 500)).toThrow(/no runner/);
  });

  it("rejects a fee bigger than the price", () => {
    expect(() => buildRelease({ ...job, platformFeeKes: 600 }, 500)).toThrow(LedgerError);
  });
});

describe("refund on CANCELLED / upheld dispute", () => {
  it("returns the full amount from escrow to cash, balanced", () => {
    const refund = buildRefund(job, 500);
    expect(isBalanced(refund)).toBe(true);
    expect(refund.find((p) => p.account === "ESCROW")).toMatchObject({ direction: "DEBIT", amountKes: 500 });
    expect(refund.find((p) => p.account === "CASH")).toMatchObject({ direction: "CREDIT", amountKes: 500, userId: "c1" });
    expect(escrowBalance([...buildHold(job), ...refund])).toBe(0);
  });

  it("cannot refund when nothing is held (e.g. already released or refunded)", () => {
    expect(() => buildRefund(job, 0)).toThrow(LedgerError);
  });
});

describe("whole lifecycle", () => {
  it("hold then release, hold then refund: every transaction balances and escrow ends at zero", () => {
    for (const finish of [buildRelease, buildRefund]) {
      const hold = buildHold(job);
      const held = escrowBalance(hold);
      expect(held).toBe(500);
      const all = [...hold, ...finish(job, held)];
      expect(escrowBalance(all)).toBe(0);
      const byTx = Map.groupBy(all, (p) => p.transactionId);
      expect(byTx.size).toBe(2);
      for (const group of byTx.values()) expect(isBalanced(group)).toBe(true);
      // Across the whole ledger, debits equal credits too.
      expect(sum(all, "DEBIT")).toBe(sum(all, "CREDIT"));
    }
  });

  it("after a release, a second release or a refund is impossible (escrow is 0)", () => {
    const all = [...buildHold(job), ...buildRelease(job, 500)];
    const held = escrowBalance(all);
    expect(() => buildRelease(job, held)).toThrow(LedgerError);
    expect(() => buildRefund(job, held)).toThrow(LedgerError);
  });
});
