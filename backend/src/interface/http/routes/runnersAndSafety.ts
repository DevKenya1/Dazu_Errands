import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  CreatedDtoSchema,
  EarningsDtoSchema,
  PanicBodySchema,
  RunnerLocationBodySchema,
  RunnerProfileDtoSchema,
  RunnerStatusBodySchema,
  SubmitVerificationBodySchema,
  VerificationDtoSchema,
  VerificationListSchema,
} from "@dazu/shared";
import type { Verification } from "../../../domain/entities";
import { bearer, errorResponses, type RouteContext } from "../context";
import { toPanicDto, toRunnerProfileDto } from "../presenters";

const toVerificationDto = (v: Verification) => ({
  id: v.id,
  type: v.type,
  status: v.status,
  notes: v.notes,
  fileId: v.documentRef,
  details: v.details,
  createdAt: v.createdAt.toISOString(),
});

export const runnerRoutes = (ctx: RouteContext) => async (app: FastifyInstance) => {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { useCases: uc, auth } = ctx;
  const secured = { security: bearer, tags: ["runners"] };
  const profile = { 200: RunnerProfileDtoSchema, ...errorResponses };

  r.get("/runners/me", { preHandler: auth(["RUNNER"]), schema: { ...secured, summary: "My runner profile (tier, online, last location)", response: profile } }, async (req) =>
    toRunnerProfileDto(await uc.getRunnerProfile.execute({ actor: req.actor! })),
  );

  r.get(
    "/runners/me/verifications",
    { preHandler: auth(["RUNNER"]), schema: { ...secured, summary: "My verification items and their review status", response: { 200: VerificationListSchema, ...errorResponses } } },
    async (req) => ({ verifications: (await uc.listMyVerifications.execute({ actor: req.actor! })).map(toVerificationDto) }),
  );

  r.post(
    "/runners/me/verifications",
    {
      preHandler: auth(["RUNNER"]),
      schema: { ...secured, summary: "Submit an ID, selfie or police clearance (uploaded via /uploads) or the guarantor's details", body: SubmitVerificationBodySchema, response: { 201: VerificationDtoSchema, ...errorResponses } },
    },
    async (req, reply) => reply.status(201).send(toVerificationDto(await uc.submitVerification.execute({ actor: req.actor!, ...req.body }))),
  );

  r.get(
    "/runners/me/earnings",
    { preHandler: auth(["RUNNER"]), schema: { ...secured, summary: "What I have earned", response: { 200: EarningsDtoSchema, ...errorResponses } } },
    async (req) => {
      const e = await uc.getEarnings.execute({ actor: req.actor! });
      return { ...e, items: e.items.map((i) => ({ ...i, at: i.at.toISOString() })) };
    },
  );

  r.put(
    "/runners/me/status",
    { preHandler: auth(["RUNNER"]), schema: { ...secured, summary: "Go online or offline (tier 0 runners cannot go online)", body: RunnerStatusBodySchema, response: profile } },
    async (req) => toRunnerProfileDto(await uc.setRunnerOnline.execute({ actor: req.actor!, isOnline: req.body.isOnline })),
  );

  r.put(
    "/runners/me/location",
    { preHandler: auth(["RUNNER"]), schema: { ...secured, summary: "Report my location. Customers on my active jobs get it on the realtime stream", body: RunnerLocationBodySchema, response: profile } },
    async (req) => toRunnerProfileDto(await uc.updateRunnerLocation.execute({ actor: req.actor!, location: req.body })),
  );
};

export const safetyRoutes = (ctx: RouteContext) => async (app: FastifyInstance) => {
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.post(
    "/panic",
    {
      preHandler: ctx.auth(["CUSTOMER", "RUNNER"]),
      schema: { security: bearer, tags: ["safety"], summary: "Panic button. Optionally tied to a job and a location", body: PanicBodySchema, response: { 201: CreatedDtoSchema, ...errorResponses } },
    },
    async (req, reply) => {
      const alert = await ctx.useCases.raisePanicAlert.execute({ actor: req.actor!, jobId: req.body.jobId, location: req.body.location });
      return reply.status(201).send(toPanicDto(alert));
    },
  );
};
