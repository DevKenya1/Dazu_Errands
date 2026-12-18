import type { Actor } from "../../domain/constants";
import type { Job, JobEvent } from "../../domain/entities";
import type { AppDeps } from "../deps";
import { forbidden, notFound } from "../errors";

/** A user may see a job if they are its customer, its runner, the runner it is offered to, or an admin. */
export function canView(actor: Actor, job: Job): boolean {
  if (actor.role === "ADMIN") return true;
  if (!actor.userId) return false;
  return job.customerId === actor.userId || job.runnerId === actor.userId || job.offeredRunnerId === actor.userId;
}

export class GetJob {
  constructor(private deps: AppDeps) {}
  async execute({ actor, jobId }: { actor: Actor; jobId: string }): Promise<Job> {
    const job = await this.deps.uow.run((r) => r.jobs.findById(jobId));
    if (!job) throw notFound("Job");
    if (!canView(actor, job)) throw forbidden("This is not your job");
    return job;
  }
}

export class GetJobEvents {
  constructor(private deps: AppDeps) {}
  async execute({ actor, jobId }: { actor: Actor; jobId: string }): Promise<JobEvent[]> {
    return this.deps.uow.run(async (r) => {
      const job = await r.jobs.findById(jobId);
      if (!job) throw notFound("Job");
      if (!canView(actor, job)) throw forbidden("This is not your job");
      return r.jobs.listEvents(jobId);
    });
  }
}

/** Customers see their jobs; runners see their jobs plus offers waiting for them; admins see jobs awaiting a runner. */
export class ListMyJobs {
  constructor(private deps: AppDeps) {}
  async execute({ actor }: { actor: Actor }): Promise<Job[]> {
    return this.deps.uow.run(async (r) => {
      const id = actor.userId!;
      if (actor.role === "CUSTOMER") return r.jobs.listForCustomer(id);
      if (actor.role === "RUNNER") {
        const [offered, mine] = await Promise.all([r.jobs.listOfferedTo(id), r.jobs.listForRunner(id)]);
        return [...offered, ...mine];
      }
      return r.jobs.listAwaitingRunner();
    });
  }
}
