import { SYSTEM_ACTOR, type Actor } from "../../domain/constants";
import type { Job } from "../../domain/entities";
import { toSnapshot } from "../../domain/entities";
import { planDispatch } from "../../domain/dispatch";
import type { AppDeps } from "../deps";
import { forbidden, notFound } from "../errors";
import { runJobAction } from "../services/runJobAction";

/**
 * Move one job forward in dispatch:
 *  - REQUESTED: offer to the nearest eligible runner (or FAILED_REASSIGN if there is none)
 *  - OFFERED and the 3-minute offer has expired: offer to the next nearest runner (or FAILED_REASSIGN)
 *  - otherwise nothing changes.
 * Returns the job as it is afterwards.
 */
export async function dispatchJob(deps: AppDeps, jobId: string): Promise<Job> {
  const { uow, clock, sms } = deps;
  const plan = await uow.run(async (r) => {
    const job = await r.jobs.findById(jobId);
    if (!job) throw notFound("Job");
    const candidates = await r.runners.listDispatchCandidates();
    return { job, action: planDispatch(toSnapshot(job), job.pickup, candidates, clock.now()) };
  });
  if (!plan.action) return plan.job;

  const updated = await runJobAction(deps, jobId, plan.action, SYSTEM_ACTOR);

  if (updated.status === "OFFERED" && updated.offeredRunnerId) {
    // Tell the runner they have an offer. Best effort: a failed text must not undo the offer.
    const runner = await uow.run((r) => r.users.findById(updated.offeredRunnerId!));
    if (runner) {
      await sms
        .send(runner.phone, `New Dazu errand: ${updated.description} (KES ${updated.priceKes}). Open the app within 3 minutes to accept.`)
        .catch((e) => console.error("Offer SMS failed", e));
    }
  }
  return updated;
}

/** Admin: nudge a specific job through dispatch (for example after a FAILED_REASSIGN retry). */
export class OfferJob {
  constructor(private deps: AppDeps) {}
  async execute(input: { actor: Actor; jobId: string }): Promise<Job> {
    if (input.actor.role !== "ADMIN") throw forbidden("Only admins can trigger dispatch");
    const job = await this.deps.uow.run((r) => r.jobs.findById(input.jobId));
    if (!job) throw notFound("Job");
    // A job that ran out of runners is put back in the queue first, with everyone eligible again.
    if (job.status === "FAILED_REASSIGN") await runJobAction(this.deps, job.id, { type: "RETRY_DISPATCH" }, input.actor);
    return dispatchJob(this.deps, input.jobId);
  }
}

/** Timer job: runs dispatch for every job waiting for a runner. main.ts calls this every 30 seconds. */
export class DispatchPendingJobs {
  constructor(private deps: AppDeps) {}
  async execute(): Promise<number> {
    const jobs = await this.deps.uow.run((r) => r.jobs.listAwaitingRunner());
    let moved = 0;
    for (const j of jobs) {
      const after = await dispatchJob(this.deps, j.id).catch((e) => {
        console.error(`Dispatch failed for job ${j.id}`, e);
        return j;
      });
      if (after.status !== j.status || after.offeredRunnerId !== j.offeredRunnerId) moved++;
    }
    return moved;
  }
}
