import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { PanicBodySchema, PanicDtoSchema, RunnerLocationBodySchema, RunnerProfileDtoSchema, RunnerStatusBodySchema } from "@dazu/shared";
import { bearer, errorResponses, type RouteContext } from "../context";
import { toPanicDto, toRunnerProfileDto } from "../presenters";

export const runnerRoutes = (ctx: RouteContext) => async (app: FastifyInstance) => {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { useCases: uc, auth } = ctx;
  const secured = { security: bearer, tags: ["runners"] };
  const profile = { 200: RunnerProfileDtoSchema, ...errorResponses };

  r.get("/runners/me", { preHandler: auth(["RUNNER"]), schema: { ...secured, summary: "My runner profile (tier, online, last location)", response: profile } }, async (req) =>
    toRunnerProfileDto(await uc.getRunnerProfile.execute({ actor: req.actor! })),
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
      schema: { security: bearer, tags: ["safety"], summary: "Panic button. Optionally tied to a job and a location", body: PanicBodySchema, response: { 201: PanicDtoSchema, ...errorResponses } },
    },
    async (req, reply) => {
      const alert = await ctx.useCases.raisePanicAlert.execute({ actor: req.actor!, jobId: req.body.jobId, location: req.body.location });
      return reply.status(201).send(toPanicDto(alert));
    },
  );
};
