import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  AdvanceBodySchema,
  CreateJobBodySchema,
  DeliverBodySchema,
  JobDtoSchema,
  JobEventsResponseSchema,
  JobListResponseSchema,
  JobStreamEventSchema,
  ReasonBodySchema,
  ResolveDisputeBodySchema,
  type JobStreamEvent,
} from "@dazu/shared";
import type { Actor } from "../../../domain/constants";
import { jobTopic } from "../../../application/ports/providers";
import { bearer, errorResponses, IdParams, type RouteContext } from "../context";
import { toJobDto, toJobEventDto } from "../presenters";

export const jobRoutes = (ctx: RouteContext) => async (app: FastifyInstance) => {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { useCases: uc, auth } = ctx;
  const secured = { security: bearer, tags: ["jobs"] };
  const job = { 200: JobDtoSchema, ...errorResponses };

  r.post(
    "/jobs",
    {
      preHandler: auth(["CUSTOMER"]),
      schema: { ...secured, summary: "Request an errand (customer). Takes payment, holds it in escrow, offers the job to the nearest runner", body: CreateJobBodySchema, response: { 201: JobDtoSchema, 402: errorResponses[400], ...errorResponses } },
    },
    async (req, reply) => {
      const actor = req.actor!;
      const created = await uc.requestErrand.execute({ actor, ...req.body });
      return reply.status(201).send(toJobDto(created, actor));
    },
  );

  r.get(
    "/jobs",
    { preHandler: auth(), schema: { ...secured, summary: "My jobs. Runners also see offers waiting for them; admins see jobs awaiting a runner", response: { 200: JobListResponseSchema, ...errorResponses } } },
    async (req) => ({ jobs: (await uc.listMyJobs.execute({ actor: req.actor! })).map((j) => toJobDto(j, req.actor!)) }),
  );

  r.get(
    "/jobs/:id",
    { preHandler: auth(), schema: { ...secured, summary: "One job", params: IdParams, response: job } },
    async (req) => toJobDto(await uc.getJob.execute({ actor: req.actor!, jobId: req.params.id }), req.actor!),
  );

  r.get(
    "/jobs/:id/events",
    { preHandler: auth(), schema: { ...secured, summary: "Audit log: every state change of the job", params: IdParams, response: { 200: JobEventsResponseSchema, ...errorResponses } } },
    async (req) => ({ events: (await uc.getJobEvents.execute({ actor: req.actor!, jobId: req.params.id })).map(toJobEventDto) }),
  );

  // ----- state changes: one route per use case -----

  const action = <B>(
    path: string,
    summary: string,
    roles: ("CUSTOMER" | "RUNNER" | "ADMIN")[],
    body: import("zod").ZodType<B> | undefined,
    run: (actor: Actor, jobId: string, body: B) => Promise<import("../../../domain/entities").Job>,
  ) =>
    r.post(
      `/jobs/:id/${path}`,
      { preHandler: auth(roles), schema: { ...secured, summary, params: IdParams, ...(body ? { body } : {}), response: job } },
      async (req) => {
        const actor = req.actor!;
        return toJobDto(await run(actor, (req.params as { id: string }).id, req.body as B), actor);
      },
    );

  action("dispatch", "Admin: run dispatch for this job now", ["ADMIN"], undefined, (actor, jobId) => uc.offerJob.execute({ actor, jobId }));
  action("accept", "Runner: accept the offer", ["RUNNER"], undefined, (actor, jobId) => uc.acceptJob.execute({ actor, jobId }));
  action("decline", "Runner: decline the offer (goes to the next runner)", ["RUNNER"], undefined, (actor, jobId) => uc.declineJob.execute({ actor, jobId }));
  action("advance", "Runner: report progress (arrived at pickup, picked up, in transit, arrived at drop-off)", ["RUNNER"], AdvanceBodySchema, (actor, jobId, b) => uc.advanceJobStatus.execute({ actor, jobId, action: b.action }));
  action("deliver", "Runner: hand over the goods using the receiver's 4-digit PIN", ["RUNNER"], DeliverBodySchema, (actor, jobId, b) => uc.verifyDeliveryPin.execute({ actor, jobId, pin: b.pin }));
  action("complete", "Customer: confirm delivery and release payment to the runner", ["CUSTOMER", "ADMIN"], undefined, (actor, jobId) => uc.completeJob.execute({ actor, jobId }));
  action("cancel", "Customer: cancel before pickup (refunds payment)", ["CUSTOMER", "ADMIN"], ReasonBodySchema.nullish(), (actor, jobId, b) => uc.cancelJob.execute({ actor, jobId, reason: b?.reason }));
  action("dispute", "Raise a dispute (freezes the money until an admin decides)", ["CUSTOMER", "RUNNER", "ADMIN"], ReasonBodySchema.nullish(), (actor, jobId, b) => uc.disputeJob.execute({ actor, jobId, reason: b?.reason }));
  action("resolve-dispute", "Admin: REFUND the customer or RELEASE to the runner", ["ADMIN"], ResolveDisputeBodySchema, (actor, jobId, b) => uc.resolveDispute.execute({ actor, jobId, outcome: b.outcome }));

  // ----- realtime: Server-Sent Events -----

  r.get(
    "/jobs/:id/stream",
    {
      preHandler: auth([], { allowQueryToken: true }),
      schema: {
        ...secured,
        summary: "Server-Sent Events: job.status, runner.location and panic events. Browsers pass ?access_token=",
        description: "Each message's data is a JSON JobStreamEvent. A `job.status` event with the current status is sent first.",
        params: IdParams,
      },
    },
    async (req, reply) => {
      const actor = req.actor!;
      const current = await uc.getJob.execute({ actor, jobId: req.params.id }); // also checks access

      const origin = req.headers.origin;
      reply.hijack(); // we write to the raw socket from here on
      const res = reply.raw;
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
        ...(origin && ctx.corsOrigins.includes(origin) ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
      });
      const send = (e: JobStreamEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
      res.write("retry: 3000\n\n");
      send({ type: "job.status", jobId: current.id, status: current.status, action: "SNAPSHOT", at: new Date().toISOString() });

      const unsubscribe = ctx.events.subscribe(jobTopic(current.id), (event) => {
        const parsed = JobStreamEventSchema.safeParse(event);
        if (parsed.success) send(parsed.data);
      });
      const heartbeat = setInterval(() => res.write(": keep-alive\n\n"), 25_000);
      req.raw.on("close", () => {
        clearInterval(heartbeat);
        unsubscribe();
      });
    },
  );
};
