import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  CreateJobBodySchema,
  DemoResolveBodySchema,
  ErrorResponseSchema,
  FilePurposeSchema,
  PaymentIntentDtoSchema,
  PublicTrackingDtoSchema,
  UploadDtoSchema,
} from "@dazu/shared";
import { z } from "zod";
import { AppError } from "../../../application/errors";
import { bearer, errorResponses, IdParams, type RouteContext } from "../context";
import { toPaymentIntentDto, toPublicTrackingDto } from "../presenters";

/** Checkout (M-Pesa prompt), the public tracking page, and file uploads/downloads. */
export const customerRoutes = (ctx: RouteContext) => async (app: FastifyInstance) => {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { useCases: uc, auth } = ctx;

  // ----- payments -----

  const pay = { security: bearer, tags: ["payments"] };
  const intent = { 200: PaymentIntentDtoSchema, ...errorResponses };

  r.post(
    "/payments/checkout",
    {
      preHandler: auth(["CUSTOMER"]),
      schema: { ...pay, summary: "Start paying for an errand (M-Pesa prompt). The job is created once the payment succeeds", body: CreateJobBodySchema, response: { 201: PaymentIntentDtoSchema, ...errorResponses } },
    },
    async (req, reply) => {
      const i = await uc.startCheckout.execute({ actor: req.actor!, errand: req.body });
      return reply.status(201).send(toPaymentIntentDto(i, ctx.demoMode));
    },
  );

  r.get(
    "/payments/:id",
    { preHandler: auth(["CUSTOMER"]), schema: { ...pay, summary: "Check a payment. Poll this while the M-Pesa prompt is open", params: IdParams, response: intent } },
    async (req) => toPaymentIntentDto(await uc.getPaymentIntent.execute({ actor: req.actor!, intentId: req.params.id }), ctx.demoMode),
  );

  r.post(
    "/payments/:id/demo-resolve",
    { preHandler: auth(["CUSTOMER"]), schema: { ...pay, summary: "DEMO_MODE only: approve or decline the pretend M-Pesa prompt", params: IdParams, body: DemoResolveBodySchema, response: intent } },
    async (req) => toPaymentIntentDto(await uc.simulatePayment.execute({ actor: req.actor!, intentId: req.params.id, outcome: req.body.outcome }), ctx.demoMode),
  );

  // ----- public tracking (no login: the link is the credential) -----

  r.get(
    "/public/track/:token",
    {
      schema: {
        tags: ["public"],
        summary: "Read-only tracking page data for someone the customer shared a link with",
        params: z.object({ token: z.string().min(10).max(100) }),
        response: { 200: PublicTrackingDtoSchema, 404: ErrorResponseSchema },
      },
    },
    async (req, reply) => {
      reply.header("Cache-Control", "no-store");
      return toPublicTrackingDto(await uc.getPublicTracking.execute({ token: req.params.token }));
    },
  );

  // ----- uploads -----

  r.post(
    "/uploads",
    {
      preHandler: auth(["RUNNER"]),
      schema: {
        security: bearer,
        tags: ["files"],
        summary: "Runner: upload a document or photo (multipart form: field `purpose` first, then `file`; JPG, PNG, WebP or PDF up to 8 MB)",
        consumes: ["multipart/form-data"],
        response: { 201: UploadDtoSchema, ...errorResponses },
      },
    },
    async (req, reply) => {
      const part = await req.file();
      if (!part) throw new AppError("VALIDATION", "NO_FILE", "Attach a file");
      const raw = part.fields.purpose;
      const value = raw && !Array.isArray(raw) && "value" in raw ? raw.value : undefined;
      const purpose = FilePurposeSchema.safeParse(value);
      if (!purpose.success) throw new AppError("VALIDATION", "BAD_PURPOSE", "Send a `purpose` field before the file");
      const bytes = await part.toBuffer();
      if (part.file.truncated) throw new AppError("VALIDATION", "FILE_TOO_LARGE", "The file is larger than 8 MB");
      const f = await uc.uploadFile.execute({ actor: req.actor!, bytes, mime: part.mimetype, purpose: purpose.data });
      return reply.status(201).send({ id: f.id, purpose: purpose.data, mime: f.mime, sizeBytes: f.sizeBytes });
    },
  );

  r.get(
    "/files/:id",
    { preHandler: auth(), schema: { security: bearer, tags: ["files"], summary: "Download a file you own, or a job photo you are allowed to see", params: IdParams } },
    async (req, reply) => {
      const { file, bytes } = await uc.getFile.execute({ actor: req.actor!, fileId: req.params.id });
      return reply.header("Content-Type", file.mime).header("Cache-Control", "private, max-age=3600").send(bytes);
    },
  );
};
