import type { FastifyError, FastifyInstance } from "fastify";
import { hasZodFastifySchemaValidationErrors, isResponseSerializationError } from "fastify-type-provider-zod";
import { AppError, type AppErrorKind } from "../../application/errors";

const STATUS: Record<AppErrorKind, number> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  PAYMENT_FAILED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
};

/** Every error leaves the API as { error: { code, message, details? } }. */
export function registerErrorHandling(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError | Error, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(STATUS[err.kind]).send({ error: { code: err.code, message: err.message } });
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.status(400).send({
        error: { code: "VALIDATION_ERROR", message: "Request validation failed", details: err.validation.map((v) => ({ path: v.instancePath, message: v.message })) },
      });
    }
    if (isResponseSerializationError(err)) {
      req.log.error({ err }, "Response did not match its schema");
      return reply.status(500).send({ error: { code: "INTERNAL", message: "Something went wrong" } });
    }
    const status = (err as FastifyError).statusCode;
    if (status && status < 500) {
      return reply.status(status).send({ error: { code: (err as FastifyError).code ?? "BAD_REQUEST", message: err.message } });
    }
    req.log.error({ err }, "Unhandled error");
    return reply.status(500).send({ error: { code: "INTERNAL", message: "Something went wrong" } });
  });

  app.setNotFoundHandler((req, reply) =>
    reply.status(404).send({ error: { code: "NOT_FOUND", message: `Route ${req.method} ${req.url} not found` } }),
  );
}
