import type { Actor } from "../../domain/constants";
import type { Complaint, Job, PanicAlert, RunnerProfile, User, Verification } from "../../domain/entities";
import { computeTier, latestPerType } from "../../domain/tiers";
import type { AppDeps } from "../deps";
import { AppError, forbidden, notFound } from "../errors";
import type { Repositories } from "../ports/repositories";

function requireAdmin(actor: Actor): string {
  if (actor.role !== "ADMIN" || !actor.userId) throw forbidden("Admins only");
  return actor.userId;
}

export interface VerificationWithRunner {
  verification: Verification;
  runner: { id: string; name: string; phone: string; tier: number };
}

async function withRunners(r: Repositories, verifications: Verification[]): Promise<VerificationWithRunner[]> {
  const ids = [...new Set(verifications.map((v) => v.runnerId))];
  const [users, profiles] = await Promise.all([r.users.findByIds(ids), r.runners.getProfiles(ids)]);
  return verifications.map((verification) => {
    const u = users.find((x) => x.id === verification.runnerId);
    return {
      verification,
      runner: { id: verification.runnerId, name: u?.name ?? "Runner", phone: u?.phone ?? "", tier: profiles.find((p) => p.userId === verification.runnerId)?.tier ?? 0 },
    };
  });
}

/** The queue of documents waiting for an admin decision, oldest first. */
export class ListPendingVerifications {
  constructor(private deps: AppDeps) {}
  execute({ actor }: { actor: Actor }): Promise<VerificationWithRunner[]> {
    requireAdmin(actor);
    return this.deps.uow.run(async (r) => withRunners(r, await r.verifications.listByStatus(["PENDING"])));
  }
}

/**
 * Approve or reject one document. Approvals go through the KycProvider first (a mock in this prototype; a real
 * identity service later) and fail the document if the check fails. Afterwards the runner's tier is recomputed
 * from everything that is approved: ID + selfie = 1, + guarantor = 2, + police clearance = 3.
 */
export class ReviewVerification {
  constructor(private deps: AppDeps) {}

  async execute(input: { actor: Actor; verificationId: string; decision: "APPROVED" | "REJECTED"; notes?: string }): Promise<{ result: VerificationWithRunner; tier: number }> {
    const adminId = requireAdmin(input.actor);
    const { uow, clock, kyc, sms } = this.deps;

    const outcome = await uow.run(async (r) => {
      const v = await r.verifications.findById(input.verificationId);
      if (!v) throw notFound("Verification");
      if (v.status !== "PENDING") throw new AppError("CONFLICT", "ALREADY_REVIEWED", "This item was already reviewed");
      const runner = (await r.users.findByIds([v.runnerId]))[0];
      const mine = await r.verifications.listForRunner(v.runnerId);
      return { v, runner, mine };
    });

    let decision = input.decision;
    let notes = input.notes?.trim() || null;
    if (decision === "APPROVED") {
      const idDoc = outcome.mine.find((x) => x.type === "ID_CHECK");
      const check =
        outcome.v.type === "ID_CHECK" ? await kyc.verifyNationalId(outcome.v.documentRef ?? "", outcome.runner?.name ?? "")
        : outcome.v.type === "SELFIE" ? await kyc.matchSelfieToId(outcome.v.documentRef ?? "", idDoc?.documentRef ?? "")
        : outcome.v.type === "POLICE_CLEARANCE" ? await kyc.checkPoliceClearance(outcome.v.documentRef ?? "")
        : { passed: true };
      if (!check.passed) {
        decision = "REJECTED";
        notes = `Automatic check failed${check.reason ? `: ${check.reason}` : ""}`;
      }
    }

    const done = await uow.run(async (r) => {
      const reviewed = await r.verifications.review(outcome.v.id, { status: decision, notes, reviewedById: adminId, at: clock.now() });
      const approved = latestPerType(await r.verifications.listForRunner(outcome.v.runnerId)).filter((x) => x.status === "APPROVED").map((x) => x.type);
      const profile = await r.runners.setTier(outcome.v.runnerId, computeTier(approved));
      const [withRunner] = await withRunners(r, [reviewed]);
      return { result: withRunner, tier: profile.tier };
    });

    if (outcome.runner) {
      const text =
        decision === "APPROVED"
          ? `Dazu: your ${outcome.v.type.replace("_", " ").toLowerCase()} was approved. You are now tier ${done.tier}.`
          : `Dazu: your ${outcome.v.type.replace("_", " ").toLowerCase()} was not accepted${notes ? ` (${notes})` : ""}. Please upload it again.`;
      await sms.send(outcome.runner.phone, text).catch((e) => console.error("Verification SMS failed", e));
    }
    return done;
  }
}

export interface RunnerRow {
  profile: RunnerProfile;
  user: User;
}

export class ListRunners {
  constructor(private deps: AppDeps) {}
  execute({ actor }: { actor: Actor }): Promise<RunnerRow[]> {
    requireAdmin(actor);
    return this.deps.uow.run(async (r) => {
      const profiles = await r.runners.listAll();
      const users = await r.users.findByIds(profiles.map((p) => p.userId));
      return profiles.flatMap((profile) => {
        const user = users.find((u) => u.id === profile.userId);
        return user ? [{ profile, user }] : [];
      });
    });
  }
}

/** Live jobs (and disputes) for the admin map and lists. */
export class ListAdminJobs {
  constructor(private deps: AppDeps) {}
  execute({ actor, scope }: { actor: Actor; scope: "active" | "disputed" | "all" }): Promise<Job[]> {
    requireAdmin(actor);
    return this.deps.uow.run((r) => r.jobs.listForAdmin(scope, 100));
  }
}

export interface PanicRow {
  alert: PanicAlert;
  user: User | null;
}

export class ListPanicAlerts {
  constructor(private deps: AppDeps) {}
  execute({ actor, onlyOpen }: { actor: Actor; onlyOpen: boolean }): Promise<PanicRow[]> {
    requireAdmin(actor);
    return this.deps.uow.run(async (r) => {
      const alerts = await r.panic.list(onlyOpen ? ["ACTIVE", "ACKNOWLEDGED"] : undefined);
      const users = await r.users.findByIds([...new Set(alerts.map((a) => a.userId))]);
      return alerts.map((alert) => ({ alert, user: users.find((u) => u.id === alert.userId) ?? null }));
    });
  }
}

/** Admin takes ownership of a panic alert (acknowledge) and closes it (resolve, or mark as false alarm). */
export class UpdatePanicAlert {
  constructor(private deps: AppDeps) {}
  execute({ actor, alertId, status }: { actor: Actor; alertId: string; status: "ACKNOWLEDGED" | "RESOLVED" | "FALSE_ALARM" }): Promise<PanicRow> {
    requireAdmin(actor);
    const now = this.deps.clock.now();
    return this.deps.uow.run(async (r) => {
      const a = await r.panic.findById(alertId);
      if (!a) throw notFound("Alert");
      if (a.status === "RESOLVED" || a.status === "FALSE_ALARM") throw new AppError("CONFLICT", "ALREADY_CLOSED", "This alert is already closed");
      const updated = await r.panic.update(alertId, status === "ACKNOWLEDGED" ? { status, acknowledgedAt: now } : { status, resolvedAt: now, acknowledgedAt: a.acknowledgedAt ?? now });
      return { alert: updated, user: (await r.users.findByIds([a.userId]))[0] ?? null };
    });
  }
}

export interface ComplaintRow {
  complaint: Complaint;
  filedByName: string;
}

export class ListComplaints {
  constructor(private deps: AppDeps) {}
  execute({ actor, onlyOpen }: { actor: Actor; onlyOpen: boolean }): Promise<ComplaintRow[]> {
    requireAdmin(actor);
    return this.deps.uow.run(async (r) => {
      const list = await r.complaints.list(onlyOpen ? ["OPEN", "INVESTIGATING"] : undefined);
      const users = await r.users.findByIds([...new Set(list.map((c) => c.filedById))]);
      return list.map((complaint) => ({ complaint, filedByName: users.find((u) => u.id === complaint.filedById)?.name ?? "Unknown" }));
    });
  }
}

export class ResolveComplaint {
  constructor(private deps: AppDeps) {}
  execute({ actor, complaintId, status, resolution }: { actor: Actor; complaintId: string; status: "RESOLVED" | "REJECTED"; resolution?: string }): Promise<ComplaintRow> {
    requireAdmin(actor);
    return this.deps.uow.run(async (r) => {
      const c = await r.complaints.findById(complaintId);
      if (!c) throw notFound("Complaint");
      if (c.status === "RESOLVED" || c.status === "REJECTED") throw new AppError("CONFLICT", "ALREADY_CLOSED", "This complaint is already closed");
      const complaint = await r.complaints.resolve(complaintId, { status, resolution: resolution?.trim() || null, at: this.deps.clock.now() });
      return { complaint, filedByName: (await r.users.findByIds([c.filedById]))[0]?.name ?? "Unknown" };
    });
  }
}

/** Wipes everything and re-creates the demo accounts. Refuses unless the server runs in DEMO_MODE. */
export class ResetDemoData {
  constructor(private deps: AppDeps) {}
  async execute({ actor }: { actor: Actor }): Promise<void> {
    requireAdmin(actor);
    const { settings, demoData } = this.deps;
    if (!settings.demoMode || !demoData) throw new AppError("FORBIDDEN", "DEMO_ONLY", "Resetting data is only possible in demo mode");
    await demoData.reset();
  }
}
