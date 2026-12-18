import { describe, expect, it } from "vitest";
import { JOB_STATUSES, OFFER_TIMEOUT_MS, type Actor, type JobStatus } from "../domain/types";
import {
  TRANSITIONS,
  allowedActions,
  applyPatch,
  generatePin,
  isTerminal,
  transition,
  verifyPin,
  type JobAction,
  type JobActionType,
  type JobSnapshot,
} from "./stateMachine";

const NOW = new Date("2026-01-01T10:00:00Z");
const CUSTOMER: Actor = { role: "CUSTOMER", userId: "cust1" };
const RUNNER: Actor = { role: "RUNNER", userId: "run1" };
const ADMIN: Actor = { role: "ADMIN", userId: "adm1" };
const SYSTEM: Actor = { role: "SYSTEM" };

function job(over: Partial<JobSnapshot> = {}): JobSnapshot {
  return {
    id: "job1",
    status: "REQUESTED",
    customerId: "cust1",
    runnerId: null,
    declaredValueKes: 0,
    receiverPin: "4821",
    pinAttempts: 0,
    offeredRunnerId: null,
    offerExpiresAt: null,
    attemptedRunnerIds: [],
    ...over,
  };
}

/** A sample action for each action type, to drive the exhaustive tests. */
const SAMPLE: Record<JobActionType, JobAction> = {
  OFFER: { type: "OFFER", runnerId: "run1", runnerTier: 3 },
  REASSIGN: { type: "REASSIGN", runnerId: "run1", runnerTier: 3 },
  GIVE_UP: { type: "GIVE_UP" },
  DECLINE: { type: "DECLINE" },
  ACCEPT: { type: "ACCEPT" },
  ARRIVE_PICKUP: { type: "ARRIVE_PICKUP" },
  CONFIRM_PICKUP: { type: "CONFIRM_PICKUP" },
  START_TRANSIT: { type: "START_TRANSIT" },
  ARRIVE_DROPOFF: { type: "ARRIVE_DROPOFF" },
  DELIVER: { type: "DELIVER", pin: "4821" },
  COMPLETE: { type: "COMPLETE" },
  CANCEL: { type: "CANCEL", reason: "changed mind" },
  DISPUTE: { type: "DISPUTE", reason: "item damaged" },
  RESOLVE_REFUND: { type: "RESOLVE_REFUND" },
  RESOLVE_RELEASE: { type: "RESOLVE_RELEASE" },
  RETRY_DISPATCH: { type: "RETRY_DISPATCH" },
};
const ALL_ACTIONS = Object.keys(SAMPLE) as JobActionType[];

/** A job in `status` where the right customer / runner are in place. */
function jobIn(status: JobStatus): JobSnapshot {
  return job({
    status,
    runnerId: ["REQUESTED", "OFFERED", "FAILED_REASSIGN"].includes(status) ? null : "run1",
    offeredRunnerId: status === "OFFERED" ? "run1" : null,
    offerExpiresAt: status === "OFFERED" ? new Date(NOW.getTime() + 60_000) : null,
  });
}

describe("transitions table", () => {
  it("covers every status", () => {
    expect(Object.keys(TRANSITIONS).sort()).toEqual([...JOB_STATUSES].sort());
  });

  it("COMPLETED and CANCELLED are terminal", () => {
    expect(isTerminal("COMPLETED")).toBe(true);
    expect(isTerminal("CANCELLED")).toBe(true);
    expect(isTerminal("REQUESTED")).toBe(false);
    expect(allowedActions("COMPLETED")).toEqual([]);
  });
});

describe("every legal transition", () => {
  const legal = JOB_STATUSES.flatMap((from) =>
    (Object.entries(TRANSITIONS[from]) as [JobActionType, { to: JobStatus; actors: readonly Actor["role"][] }][]).map(
      ([type, rule]) => ({ from, type, rule }),
    ),
  );

  it.each(legal.map((l) => [`${l.from} --${l.type}--> ${l.rule.to}`, l] as const))("%s", (_name, { from, type, rule }) => {
    const actorRole = rule.actors[0];
    const actor: Actor =
      actorRole === "CUSTOMER" ? CUSTOMER : actorRole === "RUNNER" ? RUNNER : actorRole === "ADMIN" ? ADMIN : SYSTEM;
    const res = transition(jobIn(from), SAMPLE[type], actor, NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.patch.status).toBe(rule.to);
    // Every transition produces an audit event describing exactly what happened.
    expect(res.event).toMatchObject({
      jobId: "job1",
      action: type,
      fromStatus: from,
      toStatus: rule.to,
      actorRole: actor.role,
      actorId: actor.userId ?? null,
      at: NOW,
    });
  });
});

describe("every illegal transition", () => {
  const illegal = JOB_STATUSES.flatMap((from) =>
    ALL_ACTIONS.filter((type) => !TRANSITIONS[from][type]).map((type) => ({ from, type })),
  );

  it("there are illegal combinations to test", () => expect(illegal.length).toBeGreaterThan(100));

  it.each(illegal.map((i) => [`${i.from} x ${i.type}`, i] as const))("%s is rejected", (_name, { from, type }) => {
    // Admin is the most powerful actor; even they cannot skip the table.
    const res = transition(jobIn(from), SAMPLE[type], ADMIN, NOW);
    expect(res).toMatchObject({ ok: false, code: "ILLEGAL_TRANSITION" });
  });

  it("cannot skip straight from REQUESTED to DELIVERED or COMPLETED", () => {
    expect(transition(job(), SAMPLE.DELIVER, RUNNER, NOW)).toMatchObject({ ok: false, code: "ILLEGAL_TRANSITION" });
    expect(transition(job(), SAMPLE.COMPLETE, ADMIN, NOW)).toMatchObject({ ok: false, code: "ILLEGAL_TRANSITION" });
  });

  it("terminal jobs accept nothing", () => {
    for (const status of ["COMPLETED", "CANCELLED"] as const) {
      for (const type of ALL_ACTIONS) {
        expect(transition(jobIn(status), SAMPLE[type], ADMIN, NOW).ok).toBe(false);
      }
    }
  });
});

describe("who may act", () => {
  it("a customer cannot accept a job", () => {
    expect(transition(jobIn("OFFERED"), SAMPLE.ACCEPT, CUSTOMER, NOW)).toMatchObject({ ok: false, code: "ACTOR_NOT_ALLOWED" });
  });

  it("a runner cannot complete or cancel a job", () => {
    expect(transition(jobIn("DELIVERED"), SAMPLE.COMPLETE, RUNNER, NOW)).toMatchObject({ ok: false, code: "ACTOR_NOT_ALLOWED" });
    expect(transition(jobIn("ACCEPTED"), SAMPLE.CANCEL, RUNNER, NOW)).toMatchObject({ ok: false, code: "ACTOR_NOT_ALLOWED" });
  });

  it("only an admin can resolve a dispute", () => {
    expect(transition(jobIn("DISPUTED"), SAMPLE.RESOLVE_REFUND, CUSTOMER, NOW)).toMatchObject({ code: "ACTOR_NOT_ALLOWED" });
    expect(transition(jobIn("DISPUTED"), SAMPLE.RESOLVE_RELEASE, RUNNER, NOW)).toMatchObject({ code: "ACTOR_NOT_ALLOWED" });
  });

  it("a different runner cannot accept someone else's offer", () => {
    const other: Actor = { role: "RUNNER", userId: "run2" };
    expect(transition(jobIn("OFFERED"), SAMPLE.ACCEPT, other, NOW)).toMatchObject({ ok: false, code: "NOT_YOUR_JOB" });
  });

  it("a different runner cannot progress an accepted job", () => {
    const other: Actor = { role: "RUNNER", userId: "run2" };
    expect(transition(jobIn("ACCEPTED"), SAMPLE.ARRIVE_PICKUP, other, NOW)).toMatchObject({ ok: false, code: "NOT_YOUR_JOB" });
  });

  it("another customer cannot cancel my job", () => {
    const other: Actor = { role: "CUSTOMER", userId: "cust2" };
    expect(transition(job(), SAMPLE.CANCEL, other, NOW)).toMatchObject({ ok: false, code: "NOT_YOUR_JOB" });
  });

  it("actors without a userId cannot impersonate a customer or runner", () => {
    expect(transition(job(), SAMPLE.CANCEL, { role: "CUSTOMER" }, NOW)).toMatchObject({ code: "NOT_YOUR_JOB" });
  });
});

describe("full happy path", () => {
  it("REQUESTED -> ... -> COMPLETED, writing one event per step", () => {
    const steps: [JobAction, Actor][] = [
      [SAMPLE.OFFER, SYSTEM],
      [SAMPLE.ACCEPT, RUNNER],
      [SAMPLE.ARRIVE_PICKUP, RUNNER],
      [SAMPLE.CONFIRM_PICKUP, RUNNER],
      [SAMPLE.START_TRANSIT, RUNNER],
      [SAMPLE.ARRIVE_DROPOFF, RUNNER],
      [SAMPLE.DELIVER, RUNNER],
      [SAMPLE.COMPLETE, CUSTOMER],
    ];
    let j = job();
    const visited: JobStatus[] = [j.status];
    const events = [];
    for (const [action, actor] of steps) {
      const res = transition(j, action, actor, NOW);
      expect(res.ok, `${action.type}`).toBe(true);
      if (!res.ok) return;
      j = applyPatch(j, res.patch);
      visited.push(j.status);
      events.push(res.event);
    }
    expect(visited).toEqual([
      "REQUESTED", "OFFERED", "ACCEPTED", "AT_PICKUP", "PICKED_UP", "IN_TRANSIT", "AT_DROPOFF", "DELIVERED", "COMPLETED",
    ]);
    expect(events).toHaveLength(steps.length);
    expect(j.runnerId).toBe("run1");
    expect(j.offeredRunnerId).toBeNull();
  });

  it("dispute then admin resolution either way", () => {
    const disputed = applyPatch(jobIn("IN_TRANSIT"), (transition(jobIn("IN_TRANSIT"), SAMPLE.DISPUTE, CUSTOMER, NOW) as { patch: object }).patch);
    expect(disputed.status).toBe("DISPUTED");
    expect(transition(disputed, SAMPLE.RESOLVE_REFUND, ADMIN, NOW)).toMatchObject({ ok: true, patch: { status: "CANCELLED" } });
    expect(transition(disputed, SAMPLE.RESOLVE_RELEASE, ADMIN, NOW)).toMatchObject({ ok: true, patch: { status: "COMPLETED" } });
  });

  it("a customer can cancel before pickup but not once the item is picked up", () => {
    for (const s of ["REQUESTED", "OFFERED", "ACCEPTED", "AT_PICKUP", "FAILED_REASSIGN"] as const) {
      expect(transition(jobIn(s), SAMPLE.CANCEL, CUSTOMER, NOW).ok, s).toBe(true);
    }
    for (const s of ["PICKED_UP", "IN_TRANSIT", "AT_DROPOFF", "DELIVERED"] as const) {
      expect(transition(jobIn(s), SAMPLE.CANCEL, CUSTOMER, NOW).ok, s).toBe(false);
    }
  });
});

describe("receiver PIN", () => {
  const atDropoff = jobIn("AT_DROPOFF");

  it("verifyPin accepts only the exact 4-digit PIN", () => {
    expect(verifyPin("4821", "4821")).toBe(true);
    expect(verifyPin("4821", "4822")).toBe(false);
    expect(verifyPin("0042", "42")).toBe(false);
    expect(verifyPin("0042", "0042")).toBe(true);
    expect(verifyPin("4821", "48211")).toBe(false);
    expect(verifyPin("4821", "abcd")).toBe(false);
    expect(verifyPin("4821", "")).toBe(false);
    expect(verifyPin("12", "12")).toBe(false); // a malformed stored PIN never verifies
  });

  it("generatePin always returns 4 digits, including leading zeros", () => {
    expect(generatePin(() => 0)).toBe("0000");
    expect(generatePin(() => 0.00419)).toBe("0041");
    expect(generatePin(() => 0.999999)).toBe("9999");
    for (let i = 0; i < 200; i++) expect(generatePin()).toMatch(/^\d{4}$/);
  });

  it("DELIVER with the correct PIN succeeds and stamps deliveredAt", () => {
    const res = transition(atDropoff, { type: "DELIVER", pin: "4821" }, RUNNER, NOW);
    expect(res).toMatchObject({ ok: true, patch: { status: "DELIVERED", deliveredAt: NOW } });
  });

  it("DELIVER with a wrong PIN is refused, counted and logged, and the status does not change", () => {
    const res = transition(atDropoff, { type: "DELIVER", pin: "0000" }, RUNNER, NOW);
    expect(res).toMatchObject({ ok: false, code: "WRONG_PIN", patch: { pinAttempts: 1 } });
    if (res.ok) return;
    expect(res.patch?.status).toBeUndefined();
    expect(res.event).toMatchObject({ action: "PIN_REJECTED", fromStatus: "AT_DROPOFF", toStatus: "AT_DROPOFF" });
  });

  it("a badly formatted PIN counts as wrong", () => {
    expect(transition(atDropoff, { type: "DELIVER", pin: "48" }, RUNNER, NOW)).toMatchObject({ code: "WRONG_PIN" });
  });

  it("locks after 5 wrong attempts, even for the right PIN", () => {
    let j = atDropoff;
    for (let i = 1; i <= 5; i++) {
      const res = transition(j, { type: "DELIVER", pin: "1111" }, RUNNER, NOW);
      expect(res).toMatchObject({ ok: false, code: "WRONG_PIN" });
      if (!res.ok && res.patch) j = applyPatch(j, res.patch);
    }
    expect(j.pinAttempts).toBe(5);
    expect(transition(j, { type: "DELIVER", pin: "4821" }, RUNNER, NOW)).toMatchObject({ ok: false, code: "PIN_LOCKED" });
  });

  it("the customer cannot deliver on the runner's behalf", () => {
    expect(transition(atDropoff, SAMPLE.DELIVER, CUSTOMER, NOW)).toMatchObject({ code: "ACTOR_NOT_ALLOWED" });
  });
});

describe("tier restrictions at offer time", () => {
  const highValue = job({ declaredValueKes: 25_000 });
  const offer = (tier: number, j = highValue): JobAction => ({ type: "OFFER", runnerId: "run9", runnerTier: tier });

  it("high-value jobs can only be offered to tier 3", () => {
    for (const tier of [0, 1, 2]) {
      expect(transition(highValue, offer(tier), SYSTEM, NOW)).toMatchObject({ ok: false, code: "RUNNER_NOT_ELIGIBLE" });
    }
    expect(transition(highValue, offer(3), SYSTEM, NOW).ok).toBe(true);
  });

  it("the threshold is inclusive at KES 10,000", () => {
    expect(transition(job({ declaredValueKes: 9_999 }), offer(1), SYSTEM, NOW).ok).toBe(true);
    expect(transition(job({ declaredValueKes: 10_000 }), offer(2), SYSTEM, NOW).ok).toBe(false);
  });

  it("tier 0 runners can never take jobs", () => {
    expect(transition(job(), offer(0), SYSTEM, NOW)).toMatchObject({ ok: false, code: "RUNNER_NOT_ELIGIBLE" });
  });

  it("the same rule applies when reassigning", () => {
    const offered = jobIn("OFFERED");
    offered.declaredValueKes = 50_000;
    expect(transition(offered, { type: "REASSIGN", runnerId: "run9", runnerTier: 2 }, SYSTEM, NOW)).toMatchObject({
      code: "RUNNER_NOT_ELIGIBLE",
    });
  });

  it("a runner who was already offered the job cannot be offered it again", () => {
    const j = job({ attemptedRunnerIds: ["run9"] });
    expect(transition(j, offer(3, j), SYSTEM, NOW)).toMatchObject({ code: "RUNNER_NOT_ELIGIBLE" });
  });
});

describe("offer timeout and reassignment", () => {
  it("OFFER sets a 3-minute expiry and records the runner as attempted", () => {
    const res = transition(job(), { type: "OFFER", runnerId: "runA", runnerTier: 1 }, SYSTEM, NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.patch.offerExpiresAt).toEqual(new Date(NOW.getTime() + 3 * 60 * 1000));
    expect(OFFER_TIMEOUT_MS).toBe(180_000);
    expect(res.patch.offeredRunnerId).toBe("runA");
    expect(res.patch.attemptedRunnerIds).toEqual(["runA"]);
  });

  it("the offered runner can accept before the deadline but not after", () => {
    const offered = jobIn("OFFERED"); // expires NOW + 60s
    expect(transition(offered, SAMPLE.ACCEPT, RUNNER, NOW).ok).toBe(true);
    const late = new Date(offered.offerExpiresAt!.getTime() + 1);
    expect(transition(offered, SAMPLE.ACCEPT, RUNNER, late)).toMatchObject({ ok: false, code: "OFFER_EXPIRED" });
  });

  it("REASSIGN moves the offer to the next runner and keeps the history", () => {
    const offered = { ...jobIn("OFFERED"), offeredRunnerId: "runA", attemptedRunnerIds: ["runA"] };
    const res = transition(offered, { type: "REASSIGN", runnerId: "runB", runnerTier: 2 }, SYSTEM, NOW);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const next = applyPatch(offered, res.patch);
    expect(next.status).toBe("OFFERED");
    expect(next.offeredRunnerId).toBe("runB");
    expect(next.attemptedRunnerIds).toEqual(["runA", "runB"]);
    expect(res.event.metadata).toMatchObject({ runnerId: "runB", previousRunnerId: "runA" });
  });

  it("GIVE_UP sends the job to FAILED_REASSIGN, and an admin can retry it with a clean slate", () => {
    const offered = { ...jobIn("OFFERED"), attemptedRunnerIds: ["runA", "runB"] };
    const gaveUp = transition(offered, SAMPLE.GIVE_UP, SYSTEM, NOW);
    expect(gaveUp).toMatchObject({ ok: true, patch: { status: "FAILED_REASSIGN", offeredRunnerId: null } });
    if (!gaveUp.ok) return;
    const failed = applyPatch(offered, gaveUp.patch);
    const retry = transition(failed, SAMPLE.RETRY_DISPATCH, ADMIN, NOW);
    expect(retry).toMatchObject({ ok: true, patch: { status: "REQUESTED", attemptedRunnerIds: [] } });
  });

  it("DECLINE returns the job to REQUESTED", () => {
    expect(transition(jobIn("OFFERED"), SAMPLE.DECLINE, RUNNER, NOW)).toMatchObject({
      ok: true,
      patch: { status: "REQUESTED", offeredRunnerId: null },
    });
  });
});
