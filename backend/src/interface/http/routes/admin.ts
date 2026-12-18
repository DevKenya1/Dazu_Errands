import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  AdminJobsQuerySchema,
  AdminRunnerListSchema,
  AdminVerificationListSchema,
  ComplaintDtoSchema,
  ComplaintListSchema,
  JobListResponseSchema,
  PanicActionBodySchema,
  PanicAlertDtoSchema,
  PanicAlertListSchema,
  ResolveComplaintBodySchema,
  ReviewResultSchema,
  ReviewVerificationBodySchema,
  type AdminVerificationDto,
  type PanicAlertDto,
} from "@dazu/shared";
import type { ComplaintRow, PanicRow, VerificationWithRunner } from "../../../application/usecases/admin";
import { bearer, errorResponses, IdParams, type RouteContext } from "../context";
import { toJobDto } from "../presenters";

/** ?all=true shows closed items too. (z.coerce.boolean() would treat the text "false" as true, so spell it out.) */
const OpenFilter = z.object({ all: z.enum(["true", "false"]).default("false").transform((v) => v === "true") });

const toAdminVerification = ({ verification: v, runner }: VerificationWithRunner): AdminVerificationDto => ({
  id: v.id,
  type: v.type,
  status: v.status,
  notes: v.notes,
  fileId: v.documentRef,
  details: v.details,
  createdAt: v.createdAt.toISOString(),
  runner,
});

const toPanicAlert = ({ alert: a, user }: PanicRow): PanicAlertDto => ({
  id: a.id,
  status: a.status,
  user: { id: a.userId, name: user?.name ?? "Unknown", phone: user?.phone ?? "", role: user?.role ?? "CUSTOMER" },
  jobId: a.jobId,
  location: a.lat !== null && a.lng !== null ? { lat: a.lat, lng: a.lng } : null,
  createdAt: a.createdAt.toISOString(),
  acknowledgedAt: a.acknowledgedAt?.toISOString() ?? null,
  resolvedAt: a.resolvedAt?.toISOString() ?? null,
});

const toComplaint = ({ complaint: c, filedByName }: ComplaintRow) => ({
  id: c.id,
  jobId: c.jobId,
  category: c.category,
  description: c.description,
  status: c.status,
  resolution: c.resolution,
  filedByName,
  createdAt: c.createdAt.toISOString(),
});

/** Everything under /admin. Admin role only. */
export const adminRoutes = (ctx: RouteContext) => async (app: FastifyInstance) => {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { useCases: uc } = ctx;
  const admin = ctx.auth(["ADMIN"]);
  const secured = { security: bearer, tags: ["admin"] };

  r.get(
    "/admin/verifications",
    { preHandler: admin, schema: { ...secured, summary: "Verification queue: documents waiting for review", response: { 200: AdminVerificationListSchema, ...errorResponses } } },
    async (req) => ({ verifications: (await uc.listPendingVerifications.execute({ actor: req.actor! })).map(toAdminVerification) }),
  );

  r.post(
    "/admin/verifications/:id/review",
    {
      preHandler: admin,
      schema: { ...secured, summary: "Approve or reject a document (approval runs the KYC check, then the runner's tier is recomputed)", params: IdParams, body: ReviewVerificationBodySchema, response: { 200: ReviewResultSchema, ...errorResponses } },
    },
    async (req) => {
      const { result, tier } = await uc.reviewVerification.execute({ actor: req.actor!, verificationId: req.params.id, ...req.body });
      return { verification: toAdminVerification(result), tier };
    },
  );

  r.get(
    "/admin/runners",
    { preHandler: admin, schema: { ...secured, summary: "All runners with tier, online status and last location", response: { 200: AdminRunnerListSchema, ...errorResponses } } },
    async (req) => ({
      runners: (await uc.listRunners.execute({ actor: req.actor! })).map(({ profile: p, user }) => ({
        userId: user.id,
        name: user.name,
        phone: user.phone,
        tier: p.tier,
        isOnline: p.isOnline,
        lastLocation: p.lastLat !== null && p.lastLng !== null ? { lat: p.lastLat, lng: p.lastLng } : null,
        lastLocationAt: p.lastLocationAt?.toISOString() ?? null,
      })),
    }),
  );

  r.get(
    "/admin/jobs",
    { preHandler: admin, schema: { ...secured, summary: "Jobs for the live map and lists (scope: active, disputed, all)", querystring: AdminJobsQuerySchema, response: { 200: JobListResponseSchema, ...errorResponses } } },
    async (req) => {
      const jobs = await uc.listAdminJobs.execute({ actor: req.actor!, scope: req.query.scope });
      const views = await uc.describeJobs.execute({ jobs, viewer: req.actor! });
      return { jobs: views.map((v) => toJobDto(v, req.actor!)) };
    },
  );

  r.get(
    "/admin/panic",
    { preHandler: admin, schema: { ...secured, summary: "Panic alerts (open ones by default)", querystring: OpenFilter, response: { 200: PanicAlertListSchema, ...errorResponses } } },
    async (req) => ({ alerts: (await uc.listPanicAlerts.execute({ actor: req.actor!, onlyOpen: !req.query.all })).map(toPanicAlert) }),
  );

  r.post(
    "/admin/panic/:id",
    { preHandler: admin, schema: { ...secured, summary: "Acknowledge, resolve, or mark a panic alert as a false alarm", params: IdParams, body: PanicActionBodySchema, response: { 200: PanicAlertDtoSchema, ...errorResponses } } },
    async (req) => toPanicAlert(await uc.updatePanicAlert.execute({ actor: req.actor!, alertId: req.params.id, status: req.body.status })),
  );

  r.get(
    "/admin/complaints",
    { preHandler: admin, schema: { ...secured, summary: "Complaints (open ones by default)", querystring: OpenFilter, response: { 200: ComplaintListSchema, ...errorResponses } } },
    async (req) => ({ complaints: (await uc.listComplaints.execute({ actor: req.actor!, onlyOpen: !req.query.all })).map(toComplaint) }),
  );

  r.post(
    "/admin/complaints/:id/resolve",
    { preHandler: admin, schema: { ...secured, summary: "Close a complaint", params: IdParams, body: ResolveComplaintBodySchema, response: { 200: ComplaintDtoSchema, ...errorResponses } } },
    async (req) => toComplaint(await uc.resolveComplaint.execute({ actor: req.actor!, complaintId: req.params.id, ...req.body })),
  );

  r.post(
    "/admin/demo/reset",
    { preHandler: admin, schema: { ...secured, summary: "DEMO_MODE only: wipe all data and re-create the demo accounts", response: { 200: z.object({ ok: z.literal(true) }), ...errorResponses } } },
    async (req) => {
      await uc.resetDemoData.execute({ actor: req.actor! });
      return { ok: true as const };
    },
  );
};