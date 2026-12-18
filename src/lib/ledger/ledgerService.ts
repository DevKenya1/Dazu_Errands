import type { Prisma } from "@prisma/client";
import { LedgerError, buildHold, buildRefund, buildRelease, escrowBalance, type Posting } from "./ledger";

/** Prisma-backed ledger operations. Pass a transaction client so job changes and money commit together. */
type Tx = Prisma.TransactionClient;

async function loadJobMoney(tx: Tx, jobId: string) {
  const job = await tx.job.findUniqueOrThrow({
    where: { id: jobId },
    select: { id: true, customerId: true, runnerId: true, priceKes: true, platformFeeKes: true },
  });
  return { ...job, jobId: job.id };
}

async function heldForJob(tx: Tx, jobId: string): Promise<number> {
  const entries = await tx.ledgerEntry.findMany({ where: { jobId, account: "ESCROW" } });
  return escrowBalance(entries);
}

async function write(tx: Tx, postings: Posting[]) {
  await tx.ledgerEntry.createMany({ data: postings });
}

/** Customer's payment arrives and is held in escrow. Can only happen once per job. */
export async function holdPayment(tx: Tx, jobId: string): Promise<void> {
  if ((await tx.ledgerEntry.count({ where: { jobId, kind: "HOLD" } })) > 0) {
    throw new LedgerError("Payment already held for this job");
  }
  await write(tx, buildHold(await loadJobMoney(tx, jobId)));
}

/** Job COMPLETED: pay the runner, keep our fee. Fails unless the full amount is in escrow. */
export async function releasePayment(tx: Tx, jobId: string): Promise<void> {
  const job = await loadJobMoney(tx, jobId);
  await write(tx, buildRelease(job, await heldForJob(tx, jobId)));
}

/** Job CANCELLED or dispute upheld: return escrow to the customer. Fails if nothing is held. */
export async function refundPayment(tx: Tx, jobId: string): Promise<void> {
  const job = await loadJobMoney(tx, jobId);
  await write(tx, buildRefund(job, await heldForJob(tx, jobId)));
}

/** True if every ledger transaction in the database balances. For health checks and tests. */
export async function ledgerIsBalanced(tx: Tx): Promise<boolean> {
  const rows = await tx.ledgerEntry.groupBy({ by: ["transactionId", "direction"], _sum: { amountKes: true } });
  const totals = new Map<string, number>();
  for (const r of rows) {
    const sign = r.direction === "DEBIT" ? 1 : -1;
    totals.set(r.transactionId, (totals.get(r.transactionId) ?? 0) + sign * (r._sum.amountKes ?? 0));
  }
  return [...totals.values()].every((v) => v === 0);
}
