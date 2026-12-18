import { haversineKm } from "../geo";
import { MAX_DISPATCH_RADIUS_KM, type LatLng } from "../domain/types";
import { canRunnerTakeJob } from "../domain/tiers";
import type { JobAction, JobSnapshot } from "./stateMachine";

/** A runner as seen by dispatch: profile fields flattened to plain numbers. */
export interface RunnerCandidate {
  userId: string;
  tier: number;
  isOnline: boolean;
  lat: number | null;
  lng: number | null;
}

export interface RankedRunner {
  runner: RunnerCandidate;
  distanceKm: number;
}

type DispatchJob = Pick<JobSnapshot, "declaredValueKes" | "attemptedRunnerIds">;

/** Online, located, not already tried for this job, and the right tier. */
export function isEligible(runner: RunnerCandidate, job: DispatchJob): boolean {
  return (
    runner.isOnline &&
    runner.lat !== null &&
    runner.lng !== null &&
    !job.attemptedRunnerIds.includes(runner.userId) &&
    canRunnerTakeJob(runner.tier, job.declaredValueKes)
  );
}

/** Eligible runners within range of the pickup, nearest first. */
export function rankCandidates(
  pickup: LatLng,
  job: DispatchJob,
  runners: RunnerCandidate[],
  maxKm: number = MAX_DISPATCH_RADIUS_KM,
): RankedRunner[] {
  return runners
    .filter((r) => isEligible(r, job))
    .map((runner) => ({
      runner,
      distanceKm: haversineKm(pickup, { lat: runner.lat!, lng: runner.lng! }),
    }))
    .filter((r) => r.distanceKm <= maxKm)
    .sort((a, b) => a.distanceKm - b.distanceKm || a.runner.userId.localeCompare(b.runner.userId));
}

/**
 * Decide the next system action for a job that needs a runner.
 *  - REQUESTED: offer to the nearest eligible runner, or give up.
 *  - OFFERED and the offer has expired: reassign to the next nearest, or give up.
 *  - anything else (including a live offer): nothing to do.
 */
export function planDispatch(
  job: JobSnapshot,
  pickup: LatLng,
  runners: RunnerCandidate[],
  now: Date,
): JobAction | null {
  const offerExpired =
    job.status === "OFFERED" && job.offerExpiresAt !== null && now.getTime() >= job.offerExpiresAt.getTime();
  if (job.status !== "REQUESTED" && !offerExpired) return null;

  const [best] = rankCandidates(pickup, job, runners);
  if (!best) return { type: "GIVE_UP" };
  return {
    type: job.status === "REQUESTED" ? "OFFER" : "REASSIGN",
    runnerId: best.runner.userId,
    runnerTier: best.runner.tier,
  };
}
