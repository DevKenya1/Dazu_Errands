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
