import type { Actor } from "../../domain/constants";
import type { Job, JobPhoto, Rating } from "../../domain/entities";
import type { AppDeps } from "../deps";

/** A job plus the people and attachments around it, ready to show on screen. */
export interface JobView {
  job: Job;
  customerName: string;
  runner: { id: string; name: string; tier: number } | null;
  photos: JobPhoto[];
  /** The viewer's own rating (customers only). */
  rating: Rating | null;
}

/** Adds names, tiers, photos and ratings to jobs, with a handful of batched queries (no N+1). */
export class DescribeJobs {
  constructor(private deps: AppDeps) {}

  execute({ jobs, viewer }: { jobs: Job[]; viewer: Actor }): Promise<JobView[]> {
    if (jobs.length === 0) return Promise.resolve([]);
    return this.deps.uow.run(async (r) => {
      const ids = [...new Set(jobs.flatMap((j) => [j.customerId, j.runnerId].filter((x): x is string => !!x)))];
      const runnerIds = [...new Set(jobs.map((j) => j.runnerId).filter((x): x is string => !!x))];
      const jobIds = jobs.map((j) => j.id);
      const [users, profiles, photos, ratings] = await Promise.all([
        r.users.findByIds(ids),
        r.runners.getProfiles(runnerIds),
        r.photos.listForJobs(jobIds),
        viewer.role === "CUSTOMER" && viewer.userId ? r.ratings.findForJobs(jobIds, viewer.userId) : Promise.resolve([]),
      ]);
      const name = new Map(users.map((u) => [u.id, u.name]));
      const tier = new Map(profiles.map((p) => [p.userId, p.tier]));
      return jobs.map((job) => ({
        job,
        customerName: name.get(job.customerId) ?? "Customer",
        runner: job.runnerId ? { id: job.runnerId, name: name.get(job.runnerId) ?? "Runner", tier: tier.get(job.runnerId) ?? 0 } : null,
        photos: photos.filter((p) => p.jobId === job.id),
        rating: ratings.find((x) => x.jobId === job.id) ?? null,
      }));
    });
  }
}
