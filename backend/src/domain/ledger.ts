import { randomUUID } from "node:crypto";

/**
 * Double-entry ledger, pure part. Every money movement is a group of postings
 * sharing a transactionId, where total debits == total credits.
 *
 *   HOLD     Dr CASH            total      customer's payment arrives
 *            Cr ESCROW          total
 *   RELEASE  Dr ESCROW          total      job COMPLETED
 *            Cr RUNNER_EARNINGS price - fee
 *            Cr PLATFORM_REVENUE fee
 *   REFUND   Dr ESCROW          total      job CANCELLED / dispute upheld
 *            Cr CASH            total      money goes back to the customer
 */

export type LedgerAccountName = "CASH" | "ESCROW" | "RUNNER_EARNINGS" | "PLATFORM_REVENUE";
export type LedgerKindName = "HOLD" | "RELEASE" | "REFUND";

export interface Posting {
  transactionId: string;
  kind: LedgerKindName;
  jobId: string;
  account: LedgerAccountName;
  direction: "DEBIT" | "CREDIT";
  amountKes: number;
  userId: string | null;
}

export class LedgerError extends Error {}

function assertAmount(n: number, label: string) {
  if (!Number.isInteger(n) || n <= 0) throw new LedgerError(`${label} must be a positive whole number of KES`);
}

/** Throws unless debits equal credits. Call this on every group before writing it. */
export function assertBalanced(postings: Pick<Posting, "direction" | "amountKes">[]): void {
  if (postings.length < 2) throw new LedgerError("A ledger transaction needs at least two entries");
  let debits = 0;
  let credits = 0;
  for (const p of postings) {
    assertAmount(p.amountKes, "Entry amount");
    if (p.direction === "DEBIT") debits += p.amountKes;
    else credits += p.amountKes;
  }
  if (debits !== credits) throw new LedgerError(`Unbalanced transaction: debits ${debits} != credits ${credits}`);
}

export function isBalanced(postings: Pick<Posting, "direction" | "amountKes">[]): boolean {
  try {
    assertBalanced(postings);
    return true;
  } catch {
    return false;
  }
}

/** Money currently held in escrow for a job (credits minus debits on ESCROW). */
export function escrowBalance(entries: Pick<Posting, "account" | "direction" | "amountKes">[]): number {
  return entries
    .filter((e) => e.account === "ESCROW")
    .reduce((sum, e) => sum + (e.direction === "CREDIT" ? e.amountKes : -e.amountKes), 0);
}

interface JobMoney {
  jobId: string;
  customerId: string;
  runnerId: string | null;
  priceKes: number;
  platformFeeKes: number;
}

export function buildHold(job: JobMoney, transactionId = randomUUID()): Posting[] {
  assertAmount(job.priceKes, "Price");
  const base = { transactionId, kind: "HOLD" as const, jobId: job.jobId, userId: job.customerId };
  const postings: Posting[] = [
    { ...base, account: "CASH", direction: "DEBIT", amountKes: job.priceKes },
    { ...base, account: "ESCROW", direction: "CREDIT", amountKes: job.priceKes },
  ];
  assertBalanced(postings);
  return postings;
}

export function buildRelease(job: JobMoney, heldKes: number, transactionId = randomUUID()): Posting[] {
  if (!job.runnerId) throw new LedgerError("Cannot release payment: job has no runner");
  if (heldKes !== job.priceKes) throw new LedgerError(`Escrow holds ${heldKes}, expected ${job.priceKes}`);
  if (job.platformFeeKes < 0 || job.platformFeeKes > job.priceKes) throw new LedgerError("Invalid platform fee");
  const base = { transactionId, kind: "RELEASE" as const, jobId: job.jobId };
  const runnerPay = job.priceKes - job.platformFeeKes;
  const postings: Posting[] = [
    { ...base, account: "ESCROW", direction: "DEBIT", amountKes: job.priceKes, userId: job.customerId },
  ];
  if (runnerPay > 0)
    postings.push({ ...base, account: "RUNNER_EARNINGS", direction: "CREDIT", amountKes: runnerPay, userId: job.runnerId });
  if (job.platformFeeKes > 0)
    postings.push({ ...base, account: "PLATFORM_REVENUE", direction: "CREDIT", amountKes: job.platformFeeKes, userId: null });
  assertBalanced(postings);
  return postings;
}

export function buildRefund(job: JobMoney, heldKes: number, transactionId = randomUUID()): Posting[] {
  if (heldKes !== job.priceKes) throw new LedgerError(`Escrow holds ${heldKes}, expected ${job.priceKes}`);
  const base = { transactionId, kind: "REFUND" as const, jobId: job.jobId, userId: job.customerId };
  const postings: Posting[] = [
    { ...base, account: "ESCROW", direction: "DEBIT", amountKes: job.priceKes },
    { ...base, account: "CASH", direction: "CREDIT", amountKes: job.priceKes },
  ];
  assertBalanced(postings);
  return postings;
}
