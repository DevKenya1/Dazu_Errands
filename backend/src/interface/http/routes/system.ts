import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { AuthResponseSchema, HealthResponseSchema, QuoteBodySchema, QuoteDtoSchema, RequestOtpBodySchema, RequestOtpResponseSchema, UserDtoSchema, VerifyOtpBodySchema, ErrorResponseSchema } from "@dazu/shared";
import { errorResponses, bearer, type RouteContext } from "../context";
import { toUserDto } from "../presenters";

/** Health, sign-in and price quotes. */
export const systemRoutes = (ctx: RouteContext) => async (app: FastifyInstance) => {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { useCases: uc } = ctx;

  r.get("/health", { schema: { tags: ["system"], summary: "Is the API up?", response: { 200: HealthResponseSchema } } }, async () => ({
    status: "ok" as const,
    service: "dazu-backend",
    version: ctx.version,
    time: new Date().toISOString(),
    database: await ctx.checkDatabase(),
    demoMode: ctx.demoMode,
  }));

  r.post(
    "/auth/otp/request",
    { schema: { tags: ["auth"], summary: "Text a 6-digit login code to a phone", body: RequestOtpBodySchema, response: { 200: RequestOtpResponseSchema, 400: ErrorResponseSchema } } },
    async (req) => ({ sent: true as const, ...(await uc.requestOtp.execute(req.body)) }),
  );

  r.post(
    "/auth/otp/verify",
    {
      schema: {
        tags: ["auth"],
        summary: "Check the code and get a token. First sign-in creates the account (name required)",
        body: VerifyOtpBodySchema,
        response: { 200: AuthResponseSchema, 400: ErrorResponseSchema, 429: ErrorResponseSchema },
      },
    },
    async (req) => {
      const { token, user } = await uc.verifyOtp.execute(req.body);
      return { token, user: toUserDto(user) };
    },
  );

  r.get(
    "/me",
    { preHandler: ctx.auth(), schema: { tags: ["auth"], summary: "Who am I?", security: bearer, response: { 200: UserDtoSchema, ...errorResponses } } },
    async (req) => toUserDto(await uc.getMe.execute({ userId: req.actor!.userId })),
  );

  r.post(
    "/quotes",
    { schema: { tags: ["jobs"], summary: "Price an errand before requesting it", body: QuoteBodySchema, response: { 200: QuoteDtoSchema, 400: ErrorResponseSchema } } },
    async (req) => {
      const q = uc.getQuote.execute(req.body);
      return { errandType: q.errandType, distanceKm: q.distanceKm, priceKes: q.priceKes };
    },
  );
};
