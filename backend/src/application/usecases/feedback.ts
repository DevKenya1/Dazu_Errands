import type { Actor } from "../../domain/constants";
import type { Complaint, Rating } from "../../domain/entities";
import type { AppDeps } from "../deps";
import { AppError, forbidden, notFound } from "../errors";
import { runJobAction } from "../services/runJobAction";

/** Customer rates the runner after a completed job (one rating per job). */
export class RateJob {
  constructor(private deps: AppDeps) {}

  execute(input: { actor: Actor; jobId: string; stars: number; comment?: string }): Promise<Rating> {
    const { uow, ids } = this.deps;
    return uow.run(async (r) => {
      const job = await r.jobs.findById(input.jobId);
      if (!job) throw notFound("Job");
      if (input.actor.role !== "CUSTOMER" || input.actor.userId !== job.customerId) throw forbidden("Only the customer can rate this job");
      if (job.status !== "COMPLETED" || !job.runnerId) throw new AppError("CONFLICT", "NOT_COMPLETED", "You can rate a job once it is completed");
      if ((await r.ratings.findForJobs([job.id], input.actor.userId!)).length > 0) {
        throw new AppError("CONFLICT", "ALREADY_RATED", "You have already rated this job");
      }
      return r.ratings.create({ id: ids.newId(), jobId: job.id, raterId: input.actor.userId!, rateeId: job.runnerId, stars: input.stars, comment: input.comment?.trim() || null });
    });
  }
}

/**
 * Customer or runner reports a problem with a job. Optionally also freezes the payment (a dispute)
 * so that an admin decides who gets the money.
 */
export class FileComplaint {
  constructor(private deps: AppDeps) {}

  async execute(input: { actor: Actor; jobId: string; category: string; description: string; holdPayment: boolean }): Promise<Complaint> {
    const { uow, ids } = this.deps;
    const job = await uow.run((r) => r.jobs.findById(input.jobId));
    if (!job) throw notFound("Job");
    const isCustomer = input.actor.role === "CUSTOMER" && input.actor.userId === job.customerId;
    const isRunner = input.actor.role === "RUNNER" && input.actor.userId === job.runnerId;
    if (!isCustomer && !isRunner) throw forbidden("This is not your job");

    // Do the dispute first: if the job is in a state where it cannot be disputed, nothing is filed and the user is told why.
    if (input.holdPayment) await runJobAction(this.deps, job.id, { type: "DISPUTE", reason: input.description }, input.actor);

    return uow.run((r) =>
      r.complaints.create({
        id: ids.newId(),
        jobId: job.id,
        filedById: input.actor.userId!,
        againstId: isCustomer ? job.runnerId : job.customerId,
        category: input.category,
        description: input.description,
      }),
    );
  }
}
