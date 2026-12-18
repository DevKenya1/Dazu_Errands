import { haversineKm } from "./geo";
import { MAX_DISPATCH_RADIUS_KM, MAX_LOCATION_AGE_MS, type LatLng } from "./constants";
import { canRunnerTakeJob } from "./tiers";
import type { JobAction, JobSnapshot } from "./jobStateMachine";

/** A runner as seen by dispatch: profile fields flattened to plain numbers. */
export interface RunnerCandidate {
  userId: string;
  tier: number;
  isOnline: boolean;
  lat: number | null;
  lng: number | null;
  /** When the location was reported. Left out (undefined) by callers that do not track freshness. */
  lastLocationAt?: Date | null;
}

export interface RankedRunner {
  runner: RunnerCandidate;
  distanceKm: number;
}

type DispatchJob = Pick<JobSnapshot, "declaredValueKes" | "attemptedRunnerIds">;

/** True if we know when the location was reported and it is too old (or the time is missing). */
export function isStale(runner: RunnerCandidate, now: Date): boolean {
  if (runner.lastLocationAt === undefined) return false; // freshness not tracked by this caller
  return runner.lastLocationAt === null || now.getTime() - runner.lastLocationAt.getTime() > MAX_LOCATION_AGE_MS;
}

/** Online, located (recently, when `now` is given), not already tried for this job, and the right tier. */
export function isEligible(runner: RunnerCandidate, job: DispatchJob, now?: Date): boolean {
  return (
    runner.isOnline &&
    !(now && isStale(runner, now)) &&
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
  now?: Date,
): RankedRunner[] {
  return runners
    .filter((r) => isEligible(r, job, now))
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

  const [best] = rankCandidates(pickup, job, runners, MAX_DISPATCH_RADIUS_KM, now);
  if (!best) return { type: "GIVE_UP" };
  return {
    type: job.status === "REQUESTED" ? "OFFER" : "REASSIGN",
    runnerId: best.runner.userId,
    runnerTier: best.runner.tier,
  };
}
