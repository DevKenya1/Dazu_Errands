import type { GuarantorDetails } from "@dazu/shared";
import type { Actor, VerificationType } from "../../domain/constants";
import type { Verification } from "../../domain/entities";
import { latestPerType } from "../../domain/tiers";
import type { AppDeps } from "../deps";
import { AppError, forbidden } from "../errors";

function runnerId(actor: Actor): string {
  if (actor.role !== "RUNNER" || !actor.userId) throw forbidden("Only runners can do this");
  return actor.userId;
}

/** Runner submits one verification item: an uploaded document, or the guarantor's details. */
export class SubmitVerification {
  constructor(private deps: AppDeps) {}

  execute(input: { actor: Actor; type: VerificationType; fileId?: string; details?: GuarantorDetails }): Promise<Verification> {
    const id = runnerId(input.actor);
    const { uow, ids } = this.deps;
    return uow.run(async (r) => {
      const current = latestPerType(await r.verifications.listForRunner(id)).find((v) => v.type === input.type);
      if (current && current.status !== "REJECTED") {
        throw new AppError("CONFLICT", "ALREADY_SUBMITTED", current.status === "APPROVED" ? "This is already approved" : "This is already waiting for review");
      }
      if (input.type !== "GUARANTOR") {
        const file = input.fileId ? await r.files.findById(input.fileId) : null;
        if (!file || file.ownerId !== id || file.purpose !== input.type) {
          throw new AppError("VALIDATION", "BAD_FILE", `Upload the ${input.type.replace("_", " ").toLowerCase()} document first`);
        }
      } else if (!input.details) {
        throw new AppError("VALIDATION", "DETAILS_REQUIRED", "Enter your guarantor's name, phone and relationship");
      }
      return r.verifications.create({
        id: ids.newId(),
        runnerId: id,
        type: input.type,
        documentRef: input.type === "GUARANTOR" ? null : input.fileId!,
        details: input.type === "GUARANTOR" ? input.details! : null,
      });
    });
  }
}

/** The runner's own verification items (newest per type), for the "pending verification" screen. */
export class ListMyVerifications {
  constructor(private deps: AppDeps) {}

  async execute({ actor }: { actor: Actor }): Promise<Verification[]> {
    const id = runnerId(actor);
    return latestPerType(await this.deps.uow.run((r) => r.verifications.listForRunner(id)));
  }
}

export interface Earnings {
  totalKes: number;
  completedJobs: number;
  items: { jobId: string; description: string; amountKes: number; at: Date }[];
}

/** What the runner has been paid so far. */
export class GetEarnings {
  constructor(private deps: AppDeps) {}

  execute({ actor }: { actor: Actor }): Promise<Earnings> {
    const id = runnerId(actor);
    return this.deps.uow.run(async (r) => {
      const entries = await r.ledger.earningsFor(id);
      const items = await Promise.all(
        entries.map(async (e) => ({ ...e, description: (await r.jobs.findById(e.jobId))?.description ?? "Errand" })),
      );
      return { totalKes: items.reduce((s, i) => s + i.amountKes, 0), completedJobs: items.length, items: items.slice(0, 50) };
    });
  }
}