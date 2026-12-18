import { LedgerError, buildHold, buildRefund, buildRelease, escrowBalance } from "../../domain/ledger";
import type { Job } from "../../domain/entities";
import type { Repositories } from "../ports/repositories";
import { AppError } from "../errors";

// Ledger operations that run inside a caller's transaction, so money and job state commit together.

type JobMoney = Pick<Job, "id" | "customerId" | "runnerId" | "priceKes" | "platformFeeKes">;

const money = (job: JobMoney) => ({
  jobId: job.id,
  customerId: job.customerId,
  runnerId: job.runnerId,
  priceKes: job.priceKes,
  platformFeeKes: job.platformFeeKes,
});

export async function escrowHeld(repos: Repositories, jobId: string): Promise<number> {
  return escrowBalance(await repos.ledger.forJob(jobId));
}

function wrap(e: unknown): never {
  if (e instanceof LedgerError) throw new AppError("CONFLICT", "LEDGER", e.message);
  throw e;
}

/** Customer's payment arrives and goes into escrow. Allowed once per job. */
export async function holdInTx(repos: Repositories, job: JobMoney): Promise<void> {
  const existing = await repos.ledger.forJob(job.id);
  if (existing.some((p) => p.kind === "HOLD")) throw new AppError("CONFLICT", "LEDGER", "Payment already held for this job");
  await repos.ledger.add(buildHold(money(job)));
}

/** Job COMPLETED: pay the runner, keep our fee. Fails unless the full amount is in escrow. */
export async function releaseInTx(repos: Repositories, job: JobMoney): Promise<void> {
  try {
    await repos.ledger.add(buildRelease(money(job), await escrowHeld(repos, job.id)));
  } catch (e) {
    wrap(e);
  }
}

/** Job CANCELLED or dispute upheld: give the escrow back to the customer. Fails if nothing is held. */
export async function refundInTx(repos: Repositories, job: JobMoney): Promise<void> {
  try {
    await repos.ledger.add(buildRefund(money(job), await escrowHeld(repos, job.id)));
  } catch (e) {
    wrap(e);
  }
}
