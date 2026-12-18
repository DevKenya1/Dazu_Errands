import type { Actor } from "../../domain/constants";
import type { Circle } from "../../domain/entities";
import type { AppDeps } from "../deps";
import { AppError, forbidden, notFound } from "../errors";

function customerId(actor: Actor): string {
  if (actor.role !== "CUSTOMER" || !actor.userId) throw forbidden("Only customers can do this");
  return actor.userId;
}

export interface FavouriteRunner {
  runnerId: string;
  name: string;
  tier: number;
}

/** Customer marks a runner they have worked with as a favourite. */
export class AddFavouriteRunner {
  constructor(private deps: AppDeps) {}
  execute({ actor, runnerId }: { actor: Actor; runnerId: string }): Promise<void> {
    const id = customerId(actor);
    return this.deps.uow.run(async (r) => {
      const jobs = await r.jobs.listForCustomer(id);
      if (!jobs.some((j) => j.runnerId === runnerId && j.status === "COMPLETED")) {
        throw new AppError("CONFLICT", "NOT_WORKED_WITH", "You can favourite runners who have completed a job for you");
      }
      await r.favourites.add(id, runnerId);
    });
  }
}

export class RemoveFavouriteRunner {
  constructor(private deps: AppDeps) {}
  execute({ actor, runnerId }: { actor: Actor; runnerId: string }): Promise<void> {
    const id = customerId(actor);
    return this.deps.uow.run((r) => r.favourites.remove(id, runnerId));
  }
}

export class ListFavouriteRunners {
  constructor(private deps: AppDeps) {}
  execute({ actor }: { actor: Actor }): Promise<FavouriteRunner[]> {
    const id = customerId(actor);
    return this.deps.uow.run(async (r) => {
      const ids = await r.favourites.list(id);
      const [users, profiles] = await Promise.all([r.users.findByIds(ids), r.runners.getProfiles(ids)]);
      return ids.flatMap((runnerId) => {
        const u = users.find((x) => x.id === runnerId);
        return u ? [{ runnerId, name: u.name, tier: profiles.find((p) => p.userId === runnerId)?.tier ?? 0 }] : [];
      });
    });
  }
}

const MAX_MEMBERS = 8;

/** A household circle groups family members under one account owner (the base for sharing errands later). */
export class CreateCircle {
  constructor(private deps: AppDeps) {}
  execute({ actor, name }: { actor: Actor; name: string }): Promise<Circle> {
    const ownerId = customerId(actor);
    return this.deps.uow.run((r) => r.circles.create({ id: this.deps.ids.newId(), name, ownerId }));
  }
}

export class ListMyCircles {
  constructor(private deps: AppDeps) {}
  execute({ actor }: { actor: Actor }): Promise<Circle[]> {
    const id = customerId(actor);
    return this.deps.uow.run((r) => r.circles.listForUser(id));
  }
}

export class AddCircleMember {
  constructor(private deps: AppDeps) {}
  execute({ actor, circleId, phone, relation }: { actor: Actor; circleId: string; phone: string; relation?: string }): Promise<Circle> {
    const id = customerId(actor);
    return this.deps.uow.run(async (r) => {
      const circle = await r.circles.findById(circleId);
      if (!circle) throw notFound("Circle");
      if (circle.ownerId !== id) throw forbidden("Only the owner can add people");
      const user = await r.users.findByPhone(phone);
      if (!user || user.role !== "CUSTOMER") throw new AppError("NOT_FOUND", "NO_SUCH_CUSTOMER", "No Dazu customer account uses that number. Ask them to sign up first");
      if (circle.members.some((m) => m.userId === user.id)) throw new AppError("CONFLICT", "ALREADY_MEMBER", "They are already in this circle");
      if (circle.members.length >= MAX_MEMBERS) throw new AppError("CONFLICT", "CIRCLE_FULL", `A circle can have up to ${MAX_MEMBERS} people`);
      await r.circles.addMember({ circleId, userId: user.id, relation: relation?.trim() || null });
      return (await r.circles.findById(circleId))!;
    });
  }
}

/** The owner can remove anyone; members can leave. The owner cannot be removed. */
export class RemoveCircleMember {
  constructor(private deps: AppDeps) {}
  execute({ actor, circleId, userId }: { actor: Actor; circleId: string; userId: string }): Promise<Circle> {
    const id = customerId(actor);
    return this.deps.uow.run(async (r) => {
      const circle = await r.circles.findById(circleId);
      if (!circle) throw notFound("Circle");
      if (circle.ownerId !== id && userId !== id) throw forbidden("You can only remove yourself, unless you own the circle");
      if (userId === circle.ownerId) throw new AppError("CONFLICT", "OWNER_STAYS", "The owner cannot be removed");
      await r.circles.removeMember(circleId, userId);
      return (await r.circles.findById(circleId))!;
    });
  }
}