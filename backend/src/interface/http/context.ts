import { z } from "zod";
import { ErrorResponseSchema } from "@dazu/shared";
import type { EventBus } from "../../application/ports/providers";
import type { UseCases } from "../../application/usecases";
import type { makeAuth } from "./auth";

/** What route modules need. Built once in buildApp(). */
export interface RouteContext {
  useCases: UseCases;
  auth: ReturnType<typeof makeAuth>;
  events: EventBus;
  checkDatabase: () => Promise<"up" | "down" | "not_checked">;
  corsOrigins: string[];
  version: string;
  demoMode: boolean;
}

/** Error shapes shown in the OpenAPI docs for protected routes. */
export const errorResponses = {
  400: ErrorResponseSchema,
  401: ErrorResponseSchema,
  403: ErrorResponseSchema,
  404: ErrorResponseSchema,
  409: ErrorResponseSchema,
};

export const bearer = [{ bearerAuth: [] }];

export const IdParams = z.object({ id: z.string() });
