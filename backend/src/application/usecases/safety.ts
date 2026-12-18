import type { Actor, LatLng } from "../../domain/constants";
import type { PanicAlert } from "../../domain/entities";
import type { AppDeps } from "../deps";
import { forbidden, notFound } from "../errors";
import { jobTopic } from "../ports/providers";
import { canView } from "./queries";

/**
 * Customer or runner presses the panic button, optionally tied to a job they are part of.
 * Stage 1 stores the alert and pushes it on the job's realtime stream.
 * Stage 2 should notify an ops team and the user's emergency contacts.
 */
export class RaisePanicAlert {
  constructor(private deps: AppDeps) {}

  async execute(input: { actor: Actor; jobId?: string; location?: LatLng }): Promise<PanicAlert> {
    const { uow, ids, clock, events } = this.deps;
    const userId = input.actor.userId;
    if (!userId || input.actor.role === "ADMIN") throw forbidden("Only customers and runners can raise a panic alert");
    const at = clock.now();

    const alert = await uow.run(async (r) => {
      if (input.jobId) {
        const job = await r.jobs.findById(input.jobId);
        if (!job) throw notFound("Job");
        if (!canView(input.actor, job)) throw forbidden("This is not your job");
      }
      return r.panic.create({
        id: ids.newId(),
        userId,
        jobId: input.jobId ?? null,
        lat: input.location?.lat ?? null,
        lng: input.location?.lng ?? null,
        at,
      });
    });

    if (input.jobId) events.publish(jobTopic(input.jobId), { type: "panic", jobId: input.jobId, userId, at: at.toISOString() });
    console.warn(`[PANIC] user ${userId} job ${input.jobId ?? "-"} at ${at.toISOString()}`);
    return alert;
  }
}
