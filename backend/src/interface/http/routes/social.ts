import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  AddCircleMemberBodySchema,
  AddFavouriteBodySchema,
  CircleDtoSchema,
  CircleListSchema,
  CreateCircleBodySchema,
  FavouriteListSchema,
} from "@dazu/shared";
import type { Circle } from "../../../domain/entities";
import { bearer, errorResponses, IdParams, type RouteContext } from "../context";

const toCircle = (c: Circle) => ({ id: c.id, name: c.name, ownerId: c.ownerId, members: c.members });
const ok = z.object({ ok: z.literal(true) });

/** Favourite runners and household circles (customers only). */
export const socialRoutes = (ctx: RouteContext) => async (app: FastifyInstance) => {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { useCases: uc } = ctx;
  const customer = ctx.auth(["CUSTOMER"]);
  const secured = { security: bearer, tags: ["customer extras"] };

  r.get("/favourites", { preHandler: customer, schema: { ...secured, summary: "My favourite runners", response: { 200: FavouriteListSchema, ...errorResponses } } }, async (req) => ({
    favourites: await uc.listFavouriteRunners.execute({ actor: req.actor! }),
  }));

  r.post(
    "/favourites",
    { preHandler: customer, schema: { ...secured, summary: "Favourite a runner who has completed a job for you", body: AddFavouriteBodySchema, response: { 200: ok, ...errorResponses } } },
    async (req) => {
      await uc.addFavouriteRunner.execute({ actor: req.actor!, runnerId: req.body.runnerId });
      return { ok: true as const };
    },
  );

  r.delete(
    "/favourites/:id",
    { preHandler: customer, schema: { ...secured, summary: "Remove a favourite (the id is the runner's id)", params: IdParams, response: { 200: ok, ...errorResponses } } },
    async (req) => {
      await uc.removeFavouriteRunner.execute({ actor: req.actor!, runnerId: req.params.id });
      return { ok: true as const };
    },
  );

  r.get("/circles", { preHandler: customer, schema: { ...secured, summary: "Household circles I own or belong to", response: { 200: CircleListSchema, ...errorResponses } } }, async (req) => ({
    circles: (await uc.listMyCircles.execute({ actor: req.actor! })).map(toCircle),
  }));

  r.post(
    "/circles",
    { preHandler: customer, schema: { ...secured, summary: "Create a household circle", body: CreateCircleBodySchema, response: { 201: CircleDtoSchema, ...errorResponses } } },
    async (req, reply) => reply.status(201).send(toCircle(await uc.createCircle.execute({ actor: req.actor!, name: req.body.name }))),
  );

  r.post(
    "/circles/:id/members",
    { preHandler: customer, schema: { ...secured, summary: "Add a family member by phone number (they must already have a customer account)", params: IdParams, body: AddCircleMemberBodySchema, response: { 200: CircleDtoSchema, ...errorResponses } } },
    async (req) => toCircle(await uc.addCircleMember.execute({ actor: req.actor!, circleId: req.params.id, ...req.body })),
  );

  r.delete(
    "/circles/:id/members/:userId",
    { preHandler: customer, schema: { ...secured, summary: "Remove a member (owner), or leave the circle (yourself)", params: z.object({ id: z.string(), userId: z.string() }), response: { 200: CircleDtoSchema, ...errorResponses } } },
    async (req) => toCircle(await uc.removeCircleMember.execute({ actor: req.actor!, circleId: req.params.id, userId: req.params.userId })),
  );
};