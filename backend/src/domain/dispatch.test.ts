import { describe, expect, it } from "vitest";
import { OFFER_TIMEOUT_MS } from "./constants";
import { isEligible, planDispatch, rankCandidates, type RunnerCandidate } from "./dispatch";
import { applyPatch, transition, type JobSnapshot } from "./jobStateMachine";

const NOW = new Date("2026-01-01T10:00:00Z");
const PICKUP = { lat: -1.2676, lng: 36.8108 }; // Westlands

const runner = (userId: string, tier: number, lat: number, lng: number, isOnline = true): RunnerCandidate => ({
  userId, tier, isOnline, lat, lng,
});

const near = runner("near", 1, -1.2680, 36.8110); // ~50 m
const mid = runner("mid", 2, -1.2921, 36.7872); // Kilimani, ~3.7 km
const far = runner("far", 3, -1.3667, 36.75); // Lang'ata, ~13 km (out of range)

function job(over: Partial<JobSnapshot> = {}): JobSnapshot {
  return {
    id: "j1", status: "REQUESTED", customerId: "c1", runnerId: null, declaredValueKes: 0,
    receiverPin: "1234", pinAttempts: 0, offeredRunnerId: null, offerExpiresAt: null, attemptedRunnerIds: [],
    ...over,
  };
}

describe("eligibility", () => {
  it("excludes offline runners, runners without a location and tier 0", () => {
    expect(isEligible(runner("a", 1, 0, 0, false), job())).toBe(false);
    expect(isEligible({ ...near, lat: null, lng: null }, job())).toBe(false);
    expect(isEligible(runner("a", 0, 0, 0), job())).toBe(false);
    expect(isEligible(near, job())).toBe(true);
  });

  it("high-value jobs only go to tier 3", () => {
    const hv = job({ declaredValueKes: 20_000 });
    expect(isEligible(near, hv)).toBe(false);
    expect(isEligible(mid, hv)).toBe(false);
    expect(isEligible(far, hv)).toBe(true);
  });

  it("excludes runners who were already offered this job", () => {
    expect(isEligible(near, job({ attemptedRunnerIds: ["near"] }))).toBe(false);
  });
});

describe("rankCandidates", () => {
  it("orders nearest first and drops runners out of range", () => {
    const ranked = rankCandidates(PICKUP, job(), [far, mid, near]);
    expect(ranked.map((r) => r.runner.userId)).toEqual(["near", "mid"]);
    expect(ranked[0].distanceKm).toBeLessThan(0.1);
  });

  it("a larger radius brings far runners in", () => {
    expect(rankCandidates(PICKUP, job(), [far, mid, near], 20).map((r) => r.runner.userId)).toEqual(["near", "mid", "far"]);
  });
});

describe("planDispatch", () => {
  it("offers a REQUESTED job to the nearest eligible runner", () => {
    expect(planDispatch(job(), PICKUP, [mid, near], NOW)).toEqual({ type: "OFFER", runnerId: "near", runnerTier: 1 });
  });

  it("gives up when nobody is eligible", () => {
    expect(planDispatch(job(), PICKUP, [], NOW)).toEqual({ type: "GIVE_UP" });
    expect(planDispatch(job(), PICKUP, [far], NOW)).toEqual({ type: "GIVE_UP" }); // out of range
  });

  it("does nothing while an offer is still live", () => {
    const offered = job({ status: "OFFERED", offeredRunnerId: "near", offerExpiresAt: new Date(NOW.getTime() + 1000) });
    expect(planDispatch(offered, PICKUP, [mid], NOW)).toBeNull();
  });

  it("does nothing for jobs that are not waiting for a runner", () => {
    expect(planDispatch(job({ status: "ACCEPTED", runnerId: "near" }), PICKUP, [mid], NOW)).toBeNull();
  });

  it("after 3 minutes without acceptance, reassigns to the next nearest runner", () => {
    // Offer to the nearest runner
    const offer = planDispatch(job(), PICKUP, [near, mid], NOW)!;
    const offered = transition(job(), offer, { role: "SYSTEM" }, NOW);
    expect(offered.ok).toBe(true);
    if (!offered.ok) return;
    const j1 = applyPatch(job(), offered.patch);
    j1.offerExpiresAt = offered.patch.offerExpiresAt!;

    // 2m59s later: nothing happens yet
    expect(planDispatch(j1, PICKUP, [near, mid], new Date(NOW.getTime() + OFFER_TIMEOUT_MS - 1000))).toBeNull();

    // 3m00s later: the job moves to the next nearest runner, never back to the first
    const later = new Date(NOW.getTime() + OFFER_TIMEOUT_MS);
    const next = planDispatch(j1, PICKUP, [near, mid], later)!;
    expect(next).toEqual({ type: "REASSIGN", runnerId: "mid", runnerTier: 2 });
    const moved = transition(j1, next, { role: "SYSTEM" }, later);
    expect(moved).toMatchObject({ ok: true, patch: { status: "OFFERED", offeredRunnerId: "mid" } });
  });

  it("after the last runner times out, the job fails reassignment", () => {
    const j = job({
      status: "OFFERED", offeredRunnerId: "mid", attemptedRunnerIds: ["near", "mid"],
      offerExpiresAt: new Date(NOW.getTime() - 1),
    });
    const action = planDispatch(j, PICKUP, [near, mid], NOW);
    expect(action).toEqual({ type: "GIVE_UP" });
    expect(transition(j, action!, { role: "SYSTEM" }, NOW)).toMatchObject({ ok: true, patch: { status: "FAILED_REASSIGN" } });
  });

  it("a high-value job skips lower-tier runners even if they are nearer", () => {
    const hv = job({ declaredValueKes: 30_000 });
    const tier3Near = runner("t3", 3, -1.2700, 36.8100);
    expect(planDispatch(hv, PICKUP, [near, mid, tier3Near], NOW)).toEqual({ type: "OFFER", runnerId: "t3", runnerTier: 3 });
    expect(planDispatch(hv, PICKUP, [near, mid], NOW)).toEqual({ type: "GIVE_UP" });
  });
});

describe("stale locations (older than 10 minutes are ignored)", () => {
  const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);
  const fresh = { ...near, lastLocationAt: minutesAgo(9) };
  const stale = { ...mid, lastLocationAt: minutesAgo(11) };

  it("a runner whose phone last reported 11 minutes ago is skipped, 9 minutes ago is fine", () => {
    expect(isEligible(fresh, job(), NOW)).toBe(true);
    expect(isEligible(stale, job(), NOW)).toBe(false);
    expect(isEligible({ ...near, lastLocationAt: minutesAgo(10) }, job(), NOW)).toBe(true); // exactly 10 min is still allowed
  });

  it("a missing timestamp counts as stale once freshness is being checked, but not for callers that don't track it", () => {
    expect(isEligible({ ...near, lastLocationAt: null }, job(), NOW)).toBe(false);
    expect(isEligible({ ...near }, job(), NOW)).toBe(true); // undefined: freshness not tracked
    expect(isEligible({ ...near, lastLocationAt: minutesAgo(999) }, job())).toBe(true); // no `now`: no check
  });

  it("planDispatch offers to the stale runner's fresher neighbour, and gives up if everyone is stale", () => {
    expect(planDispatch(job(), PICKUP, [stale, fresh], NOW)).toEqual({ type: "OFFER", runnerId: "near", runnerTier: 1 });
    expect(planDispatch(job(), PICKUP, [{ ...near, lastLocationAt: minutesAgo(30) }, stale], NOW)).toEqual({ type: "GIVE_UP" });
    // the nearest runner is stale: the job goes to the farther, fresh one instead
    expect(planDispatch(job(), PICKUP, [{ ...near, lastLocationAt: minutesAgo(30) }, { ...mid, lastLocationAt: minutesAgo(1) }], NOW)).toEqual({ type: "OFFER", runnerId: "mid", runnerTier: 2 });
  });
});