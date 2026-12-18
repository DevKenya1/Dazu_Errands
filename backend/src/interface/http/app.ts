import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify from "fastify";
import { jsonSchemaTransform, serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import { API_PREFIX } from "@dazu/shared";
import type { TokenService, EventBus } from "../../application/ports/providers";
import type { UseCases } from "../../application/usecases";
import { makeAuth } from "./auth";
import type { RouteContext } from "./context";
import { registerErrorHandling } from "./errors";
import { adminRoutes } from "./routes/admin";
import { customerRoutes } from "./routes/customer";
import { jobRoutes } from "./routes/jobs";
import { runnerRoutes, safetyRoutes } from "./routes/runnersAndSafety";
import { socialRoutes } from "./routes/social";
import { systemRoutes } from "./routes/system";

export interface HttpDeps {
  useCases: UseCases;
  tokens: TokenService;
  events: EventBus;
  checkDatabase?: RouteContext["checkDatabase"];
  corsOrigins?: string[];
  version?: string;
  demoMode?: boolean;
  logger?: boolean;
}

/** Builds the Fastify app. Thin on purpose: parse input, call a use case, shape the output. */
export async function buildApp(deps: HttpDeps) {
  // trustProxy: the API sits behind the host's HTTPS proxy, so use X-Forwarded-* for client IP and protocol
  const app = Fastify({ logger: deps.logger ?? false, trustProxy: true });
  const corsOrigins = deps.corsOrigins ?? ["http://localhost:3000"];

  // Action endpoints like POST /jobs/:id/accept have no body, but many clients still send a JSON content type.
  // Treat an empty JSON body as "no body" instead of failing with FST_ERR_CTP_EMPTY_JSON_BODY.
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    if (body === "") return done(null, undefined);
    try {
      done(null, JSON.parse(body as string));
    } catch {
      const err = new Error("Request body is not valid JSON") as Error & { statusCode: number };
      err.statusCode = 400;
      done(err, undefined);
    }
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandling(app);

  await app.register(cors, { origin: corsOrigins, methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"] });

  await app.register(multipart, { limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 5 } });

  await app.register(swagger, {
    openapi: {
      openapi: "3.0.3",
      info: {
        title: "Dazu Errands API",
        version: deps.version ?? "0.2.0",
        description: "Trusted errands and deliveries in Nairobi. Amounts are whole KES; phones are +254.",
      },
      servers: [{ url: "/" }],
      components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } } },
      tags: [
        { name: "system" }, { name: "auth" }, { name: "jobs" }, { name: "payments" }, { name: "public" }, { name: "files" }, { name: "runners" }, { name: "safety" }, { name: "admin" }, { name: "customer extras" },
      ],
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: `${API_PREFIX}/docs` });

  const ctx: RouteContext = {
    useCases: deps.useCases,
    auth: makeAuth(deps.tokens),
    events: deps.events,
    checkDatabase: deps.checkDatabase ?? (async () => "not_checked"),
    corsOrigins,
    version: deps.version ?? "0.2.0",
    demoMode: deps.demoMode ?? false,
  };

  await app.register(
    async (v1) => {
      await v1.register(systemRoutes(ctx));
      await v1.register(jobRoutes(ctx));
      await v1.register(customerRoutes(ctx));
      await v1.register(adminRoutes(ctx));
      await v1.register(socialRoutes(ctx));
      await v1.register(runnerRoutes(ctx));
      await v1.register(safetyRoutes(ctx));
      v1.get("/openapi.json", { schema: { hide: true } }, async () => app.swagger());
    },
    { prefix: API_PREFIX },
  );

  return app;
}
