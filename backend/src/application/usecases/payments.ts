import type { AppDeps } from "../deps";
import { notFound } from "../errors";
import { holdInTx, refundInTx, releaseInTx } from "../services/ledgerOps";

// Standalone money use cases. In normal operation HoldPayment runs inside RequestErrand, and release/refund
// run inside the job state change (see runJobAction), so money and status always commit together.
// These classes exist for admin tooling and tests; none has an HTTP route yet.

export class HoldPayment {
  constructor(private deps: AppDeps) {}
  execute({ jobId }: { jobId: string }): Promise<void> {
    return this.deps.uow.run(async (r) => {
      const job = await r.jobs.findById(jobId);
      if (!job) throw notFound("Job");
      await holdInTx(r, job);
    });
  }
}

export class ReleasePayment {
  constructor(private deps: AppDeps) {}
  execute({ jobId }: { jobId: string }): Promise<void> {
    return this.deps.uow.run(async (r) => {
      const job = await r.jobs.findById(jobId);
      if (!job) throw notFound("Job");
      await releaseInTx(r, job);
    });
  }
}

export class RefundPayment {
  constructor(private deps: AppDeps) {}
  execute({ jobId }: { jobId: string }): Promise<void> {
    return this.deps.uow.run(async (r) => {
      const job = await r.jobs.findById(jobId);
      if (!job) throw notFound("Job");
      await refundInTx(r, job);
    });
  }
}

/**
 * Retries refunds that the ledger recorded but the payment provider did not accept (network error, provider down).
 * Run by the dispatch worker every tick. Returns how many were completed.
 */
export class RetryFailedRefunds {
  constructor(private deps: AppDeps) {}

  async execute(): Promise<number> {
    const { uow, payments } = this.deps;
    const pending = await uow.run((r) => r.jobs.listRefundPending());
    let done = 0;
    for (const job of pending) {
      if (!job.paymentRef) {
        await uow.run((r) => r.jobs.setRefundPending(job.id, false)); // nothing to refund at the provider
        continue;
      }
      try {
        await payments.refund(job.paymentRef, job.priceKes);
        await uow.run((r) => r.jobs.setRefundPending(job.id, false));
        done++;
      } catch (e) {
        console.error(`Refund retry failed for job ${job.id}`, e);
      }
    }
    return done;
  }
}