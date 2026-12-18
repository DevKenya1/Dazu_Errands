import type { FastifyRequest } from "fastify";
import type { Actor } from "../../domain/constants";
import { AppError, forbidden } from "../../application/errors";
import type { TokenService } from "../../application/ports/providers";

declare module "fastify" {
  interface FastifyRequest {
    /** Set by the auth hook on protected routes. */
    actor?: Actor & { userId: string };
  }
}

type Role = "CUSTOMER" | "RUNNER" | "ADMIN";

/**
 * Builds a preHandler that checks the JWT and, optionally, the role.
 * `allowQueryToken` lets browsers open SSE streams (EventSource can't set headers) with ?access_token=...
 */
export function makeAuth(tokens: TokenService) {
  return (roles: Role[] = [], options: { allowQueryToken?: boolean } = {}) =>
    async (req: FastifyRequest) => {
      const header = req.headers.authorization;
      let token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
      if (!token && options.allowQueryToken) token = (req.query as { access_token?: string }).access_token;
      if (!token) throw new AppError("UNAUTHENTICATED", "UNAUTHENTICATED", "Sign in first");
      const claims = tokens.verify(token);
      if (!claims) throw new AppError("UNAUTHENTICATED", "INVALID_TOKEN", "Your session is invalid or has expired");
      if (roles.length > 0 && !roles.includes(claims.role)) throw forbidden(`This needs the ${roles.join(" or ")} role`);
      req.actor = { role: claims.role, userId: claims.userId };
    };
}
