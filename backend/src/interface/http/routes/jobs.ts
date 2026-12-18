import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { ZodType } from "zod";
import {
  AdvanceBodySchema,
  AttachPhotoBodySchema,
  ComplaintBodySchema,
  CreateJobBodySchema,
  CreatedDtoSchema,
  DeliverBodySchema,
  JobDtoSchema,
  JobEventsResponseSchema,
  JobListResponseSchema,
  JobPhotoDtoSchema,
  JobStreamEventSchema,
  RatingBodySchema,
  ReasonBodySchema,
  ResolveDisputeBodySchema,
  ShareLinkDtoSchema,
  type JobStreamEvent,
} from "@dazu/shared";
import { z } from "zod";
import type { Actor } from "../../../domain/constants";
import type { Job } from "../../../domain/entities";
import { jobTopic } from "../../../application/ports/providers";
import { bearer, errorResponses, IdParams, type RouteContext } from "../context";
import { toCreatedDto, toJobDto, toJobEventDto } from "../presenters";

export const jobRoutes = (ctx: RouteContext) => async (app: FastifyInstance) => {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { useCases: uc, auth } = ctx;
  const secured = { security: bearer, tags: ["jobs"] };
  const job = { 200: JobDtoSchema, ...errorResponses };

  /** Job -> API shape, with runner name/tier, photos and the viewer's rating filled in. */
  const present = async (j: Job, actor: Actor) => toJobDto((await uc.describeJobs.execute({ jobs: [j], viewer: actor }))[0], actor);

  r.post(
    "/jobs",
    {
      preHandler: auth(["CUSTOMER"]),
      schema: {
        ...secured,
        summary: "Request an errand and pay in one step (needs a provider that settles at once). The website uses /payments/checkout instead",
        body: CreateJobBodySchema,
        response: { 201: JobDtoSchema, ...errorResponses, 402: errorResponses[400] },
      },
    },
    async (req, reply) => reply.status(201).send(await present(await uc.requestErrand.execute({ actor: req.actor!, ...req.body }), req.actor!)),
  );

  r.get(
    "/jobs",
    { preHandler: auth(), schema: { ...secured, summary: "My jobs. Runners also see offers waiting for them; admins see jobs awaiting a runner", response: { 200: JobListResponseSchema, ...errorResponses } } },
    async (req) => {
      const jobs = await uc.listMyJobs.execute({ actor: req.actor! });
      const views = await uc.describeJobs.execute({ jobs, viewer: req.actor! });
      return { jobs: views.map((v) => toJobDto(v, req.actor!)) };
    },
  );

  r.get(
    "/jobs/:id",
    { preHandler: auth(), schema: { ...secured, summary: "One job", params: IdParams, response: job } },
    async (req) => present(await uc.getJob.execute({ actor: req.actor!, jobId: req.params.id }), req.actor!),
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
    body: ZodType<B> | undefined,
    run: (actor: Actor, jobId: string, body: B) => Promise<Job>,
  ) =>
    r.post(
      `/jobs/:id/${path}`,
      { preHandler: auth(roles), schema: { ...secured, summary, params: IdParams, ...(body ? { body } : {}), response: job } },
      async (req) => {
        const actor = req.actor!;
        return present(await run(actor, (req.params as { id: string }).id, req.body as B), actor);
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

  // ----- trust and feedback -----

  r.post(
    "/jobs/:id/share",
    { preHandler: auth(["CUSTOMER"]), schema: { ...secured, summary: "Create a read-only tracking link for one trusted contact", params: IdParams, response: { 200: ShareLinkDtoSchema, ...errorResponses } } },
    async (req) => {
      const link = await uc.createTrackingLink.execute({ actor: req.actor!, jobId: req.params.id });
      return { token: link.token, path: `/track/${link.token}`, expiresAt: link.expiresAt.toISOString() };
    },
  );

  r.delete(
    "/jobs/:id/share",
    { preHandler: auth(["CUSTOMER"]), schema: { ...secured, summary: "Stop sharing: the tracking link stops working", params: IdParams, response: { 200: z.object({ ok: z.literal(true) }), ...errorResponses } } },
    async (req) => {
      await uc.revokeTrackingLink.execute({ actor: req.actor!, jobId: req.params.id });
      return { ok: true as const };
    },
  );

  r.post(
    "/jobs/:id/rating",
    { preHandler: auth(["CUSTOMER"]), schema: { ...secured, summary: "Rate the runner after a completed job (1 to 5 stars)", params: IdParams, body: RatingBodySchema, response: { 201: CreatedDtoSchema, ...errorResponses } } },
    async (req, reply) => {
      const rating = await uc.rateJob.execute({ actor: req.actor!, jobId: req.params.id, ...req.body });
      return reply.status(201).send(toCreatedDto({ id: rating.id, status: "RECORDED", createdAt: rating.createdAt }));
    },
  );

  r.post(
    "/jobs/:id/complaints",
    { preHandler: auth(["CUSTOMER", "RUNNER"]), schema: { ...secured, summary: "Report a problem with a job (optionally freezing the payment)", params: IdParams, body: ComplaintBodySchema, response: { 201: CreatedDtoSchema, ...errorResponses } } },
    async (req, reply) => {
      const c = await uc.fileComplaint.execute({ actor: req.actor!, jobId: req.params.id, ...req.body });
      return reply.status(201).send(toCreatedDto(c));
    },
  );

  r.post(
    "/jobs/:id/photos",
    { preHandler: auth(["RUNNER"]), schema: { ...secured, summary: "Runner: attach photo proof (uploaded via /uploads) at pickup or drop-off", params: IdParams, body: AttachPhotoBodySchema, response: { 201: JobPhotoDtoSchema, ...errorResponses } } },
    async (req, reply) => {
      const p = await uc.attachJobPhoto.execute({ actor: req.actor!, jobId: req.params.id, ...req.body });
      return reply.status(201).send({ kind: p.kind, fileId: p.fileId, createdAt: p.createdAt.toISOString() });
    },
  );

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
        "X-Accel-Buffering": "no", // tell nginx-style proxies not to buffer the stream
        ...(origin && ctx.corsOrigins.includes(origin) ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
      });
      const send = (e: JobStreamEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
      res.write("retry: 3000\n\n");
      send({ type: "job.status", jobId: current.id, status: current.status, action: "SNAPSHOT", at: new Date().toISOString() });

      const unsubscribe = ctx.events.subscribe(jobTopic(current.id), (event) => {
        const parsed = JobStreamEventSchema.safeParse(event);
        if (parsed.success) send(parsed.data);
      });
      const heartbeat = setInterval(() => res.write(": keep-alive\n\n"), 20_000);
      req.raw.on("close", () => {
        clearInterval(heartbeat);
        unsubscribe();
      });
    },
  );
};
