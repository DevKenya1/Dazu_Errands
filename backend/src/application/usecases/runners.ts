import type { Actor, LatLng } from "../../domain/constants";
import type { RunnerProfile } from "../../domain/entities";
import type { AppDeps } from "../deps";
import { AppError, forbidden } from "../errors";
import { jobTopic } from "../ports/providers";

function requireRunner(actor: Actor): string {
  if (actor.role !== "RUNNER" || !actor.userId) throw forbidden("Only runners can do this");
  return actor.userId;
}

export class GetRunnerProfile {
  constructor(private deps: AppDeps) {}
  async execute({ actor }: { actor: Actor }): Promise<RunnerProfile> {
    const id = requireRunner(actor);
    const p = await this.deps.uow.run((r) => r.runners.getProfile(id));
    if (!p) throw new AppError("NOT_FOUND", "NOT_FOUND", "Runner profile not found");
    return p;
  }
}

/** Runner goes online or offline. Unverified (tier 0) runners can't go online. */
export class SetRunnerOnline {
  constructor(private deps: AppDeps) {}
  execute({ actor, isOnline }: { actor: Actor; isOnline: boolean }): Promise<RunnerProfile> {
    const id = requireRunner(actor);
    return this.deps.uow.run(async (r) => {
      const profile = await r.runners.getProfile(id);
      if (!profile) throw new AppError("NOT_FOUND", "NOT_FOUND", "Runner profile not found");
      if (isOnline && profile.tier < 1) {
        throw new AppError("CONFLICT", "NOT_VERIFIED", "Finish ID and selfie verification before going online");
      }
      return r.runners.setOnline(id, isOnline);
    });
  }
}

/** Runner's phone reports its position. Customers watching an active job get it over the realtime stream. */
export class UpdateRunnerLocation {
  constructor(private deps: AppDeps) {}
  async execute({ actor, location }: { actor: Actor; location: LatLng }): Promise<RunnerProfile> {
    const id = requireRunner(actor);
    const at = this.deps.clock.now();
    const { profile, active } = await this.deps.uow.run(async (r) => ({
      profile: await r.runners.setLocation(id, location.lat, location.lng, at),
      active: await r.jobs.listActiveForRunner(id),
    }));
    for (const job of active) {
      this.deps.events.publish(jobTopic(job.id), { type: "runner.location", jobId: job.id, ...location, at: at.toISOString() });
    }
    return profile;
  }
}
