import type { Actor } from "../../domain/constants";
import type { Job } from "../../domain/entities";
import type { DisputeOutcome, RunnerProgressAction } from "@dazu/shared";
import type { AppDeps } from "../deps";
import { runJobAction } from "../services/runJobAction";
import { dispatchJob } from "./dispatch";

// Each use case below is one step of a job's life. They are all thin: the rules live in the domain
// state machine, and runJobAction() applies them. Who may do what is decided by the state machine.

interface Base {
  actor: Actor;
  jobId: string;
}

/** Runner accepts the offer made to them. */
export class AcceptJob {
  constructor(private deps: AppDeps) {}
  execute({ actor, jobId }: Base): Promise<Job> {
    return runJobAction(this.deps, jobId, { type: "ACCEPT" }, actor);
  }
}

/** Runner declines; the job is immediately offered to the next nearest runner. */
export class DeclineJob {
  constructor(private deps: AppDeps) {}
  async execute({ actor, jobId }: Base): Promise<Job> {
    await runJobAction(this.deps, jobId, { type: "DECLINE" }, actor);
    return dispatchJob(this.deps, jobId);
  }
}

/** Runner reports progress: arrived at pickup, picked up, in transit, arrived at drop-off. */
export class AdvanceJobStatus {
  constructor(private deps: AppDeps) {}
  execute({ actor, jobId, action }: Base & { action: RunnerProgressAction }): Promise<Job> {
    return runJobAction(this.deps, jobId, { type: action }, actor);
  }
}

/** Runner hands over the goods; the receiver's 4-digit PIN must match. */
export class VerifyDeliveryPin {
  constructor(private deps: AppDeps) {}
  execute({ actor, jobId, pin }: Base & { pin: string }): Promise<Job> {
    return runJobAction(this.deps, jobId, { type: "DELIVER", pin }, actor);
  }
}

/** Customer confirms the delivery. Releases the payment to the runner. */
export class CompleteJob {
  constructor(private deps: AppDeps) {}
  execute({ actor, jobId }: Base): Promise<Job> {
    return runJobAction(this.deps, jobId, { type: "COMPLETE" }, actor);
  }
}

/** Customer (or admin) cancels before pickup. Refunds the payment. */
export class CancelJob {
  constructor(private deps: AppDeps) {}
  execute({ actor, jobId, reason }: Base & { reason?: string }): Promise<Job> {
    return runJobAction(this.deps, jobId, { type: "CANCEL", reason }, actor);
  }
}

/** Customer or runner raises a problem once the job is under way. Freezes the money until an admin decides. */
export class DisputeJob {
  constructor(private deps: AppDeps) {}
  execute({ actor, jobId, reason }: Base & { reason?: string }): Promise<Job> {
    return runJobAction(this.deps, jobId, { type: "DISPUTE", reason }, actor);
  }
}

/** Admin decides a dispute: REFUND the customer (job CANCELLED) or RELEASE to the runner (job COMPLETED). */
export class ResolveDispute {
  constructor(private deps: AppDeps) {}
  execute({ actor, jobId, outcome }: Base & { outcome: DisputeOutcome }): Promise<Job> {
    return runJobAction(this.deps, jobId, { type: outcome === "REFUND" ? "RESOLVE_REFUND" : "RESOLVE_RELEASE" }, actor);
  }
}
