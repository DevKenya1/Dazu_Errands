import type { Actor } from "../../domain/constants";
import type { Job } from "../../domain/entities";
import { toSnapshot } from "../../domain/entities";
import { transition, type JobAction, type JobEventDraft } from "../../domain/jobStateMachine";
import type { AppDeps } from "../deps";
import { AppError, fromTransitionError, notFound } from "../errors";
import { jobTopic } from "../ports/providers";
import type { Repositories } from "../ports/repositories";
import { escrowHeld, refundInTx, releaseInTx } from "./ledgerOps";

const toNewEvent = (e: JobEventDraft) => ({
  jobId: e.jobId,
  action: e.action,
  fromStatus: e.fromStatus,
  toStatus: e.toStatus,
  actorRole: e.actorRole,
  actorId: e.actorId,
  metadata: e.metadata,
  at: e.at,
});

/**
 * The one place job state changes. Runs the domain state machine, saves the new state, writes the
 * JobEvent, and moves money (release on COMPLETED, refund on CANCELLED), all in one transaction.
 * After the commit it publishes a realtime event and, for refunds, tells the payment provider.
 */
export async function runJobAction(deps: AppDeps, jobId: string, action: JobAction, actor: Actor): Promise<Job> {
  const now = deps.clock.now();

  const outcome = await deps.uow.run(async (repos: Repositories) => {
    const job = await repos.jobs.findById(jobId);
    if (!job) throw notFound("Job");
    const result = transition(toSnapshot(job), action, actor, now);

    if (!result.ok) {
      // A wrong PIN is not a transition, but we still count it and log it, so persist before failing.
      if (result.patch && result.event) {
        await repos.jobs.update(jobId, job.status, result.patch);
        await repos.jobs.addEvent(toNewEvent(result.event));
      }
      return { failure: result, job: null, event: null, refunded: false };
    }

    if (!(await repos.jobs.update(jobId, job.status, result.patch))) {
      throw new AppError("CONFLICT", "CONCURRENT_UPDATE", "The job was changed by someone else; try again");
    }
    await repos.jobs.addEvent(toNewEvent(result.event));

    const to = result.event.toStatus;
    const updated = (await repos.jobs.findById(jobId))!;
    let refunded = false;
    if (to === "COMPLETED") await releaseInTx(repos, updated);
    if (to === "CANCELLED" && (await escrowHeld(repos, jobId)) > 0) {
      await refundInTx(repos, updated);
      refunded = true;
    }
    return { failure: null, job: updated, event: result.event, refunded };
  });

  if (outcome.failure) throw fromTransitionError(outcome.failure.code, outcome.failure.message);

  const { job, event, refunded } = outcome as { job: Job; event: JobEventDraft; refunded: boolean };
  deps.events.publish(jobTopic(jobId), {
    type: "job.status",
    jobId,
    status: event.toStatus,
    action: event.action,
    at: now.toISOString(),
  });
  if (refunded && job.paymentRef) {
    // The ledger is already correct. If telling the provider fails, remember it: the dispatch worker retries (RetryFailedRefunds).
    await deps.payments.refund(job.paymentRef, job.priceKes).catch(async (e) => {
      console.error(`Payment refund failed for job ${jobId}; will retry`, e);
      await deps.uow.run((r) => r.jobs.setRefundPending(jobId, true));
    });
  }
  return job;
}
