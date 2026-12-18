import { z } from "zod";
import {
  API_PREFIX,
  AuthResponseSchema,
  ErrorResponseSchema,
  HealthResponseSchema,
  JobDtoSchema,
  JobEventsResponseSchema,
  JobListResponseSchema,
  JobStreamEventSchema,
  PanicDtoSchema,
  QuoteDtoSchema,
  RequestOtpResponseSchema,
  RunnerProfileDtoSchema,
  UserDtoSchema,
  type AdvanceBody,
  type CreateJobBody,
  type DeliverBody,
  type JobStreamEvent,
  type PanicBody,
  type QuoteBody,
  type ReasonBody,
  type RequestOtpBody,
  type ResolveDisputeBody,
  type VerifyOtpBody,
} from "@dazu/shared";

/**
 * Typed client for the Dazu REST API. It is a pure HTTP client: it knows the URLs and the
 * request/response shapes from @dazu/shared, and nothing about the database.
 * The same file works unchanged in a React Native / Expo app (only getToken differs).
 */

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  getToken?: () => string | null;
  fetchImpl?: typeof fetch;
}

export function createApiClient({ baseUrl, getToken, fetchImpl }: ApiClientOptions) {
  const root = `${baseUrl.replace(/\/$/, "")}${API_PREFIX}`;

  async function request<S extends z.ZodType>(method: string, path: string, schema: S, body?: unknown): Promise<z.infer<S>> {
    const token = getToken?.();
    let res: Response;
    try {
      res = await (fetchImpl ?? fetch)(`${root}${path}`, {
        method,
        headers: {
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, "NETWORK", "Cannot reach the server. Check your connection.");
    }
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const parsed = ErrorResponseSchema.safeParse(json);
      throw new ApiError(res.status, parsed.success ? parsed.data.error.code : "HTTP_ERROR", parsed.success ? parsed.data.error.message : `Request failed (${res.status})`);
    }
    return schema.parse(json);
  }

  const get = <S extends z.ZodType>(path: string, schema: S) => request("GET", path, schema);
  const post = <S extends z.ZodType>(path: string, schema: S, body?: unknown) => request("POST", path, schema, body ?? {});
  const put = <S extends z.ZodType>(path: string, schema: S, body: unknown) => request("PUT", path, schema, body);
  const job = (id: string, action: string, body?: unknown) => post(`/jobs/${id}/${action}`, JobDtoSchema, body);

  return {
    health: () => get("/health", HealthResponseSchema),

    requestOtp: (body: RequestOtpBody) => post("/auth/otp/request", RequestOtpResponseSchema, body),
    verifyOtp: (body: VerifyOtpBody) => post("/auth/otp/verify", AuthResponseSchema, body),
    me: () => get("/me", UserDtoSchema),

    quote: (body: QuoteBody) => post("/quotes", QuoteDtoSchema, body),
    createJob: (body: CreateJobBody) => post("/jobs", JobDtoSchema, body),
    listJobs: () => get("/jobs", JobListResponseSchema),
    getJob: (id: string) => get(`/jobs/${id}`, JobDtoSchema),
    jobEvents: (id: string) => get(`/jobs/${id}/events`, JobEventsResponseSchema),

    acceptJob: (id: string) => job(id, "accept"),
    declineJob: (id: string) => job(id, "decline"),
    advanceJob: (id: string, body: AdvanceBody) => job(id, "advance", body),
    deliverJob: (id: string, body: DeliverBody) => job(id, "deliver", body),
    completeJob: (id: string) => job(id, "complete"),
    cancelJob: (id: string, body?: ReasonBody) => job(id, "cancel", body),
    disputeJob: (id: string, body?: ReasonBody) => job(id, "dispute", body),
    resolveDispute: (id: string, body: ResolveDisputeBody) => job(id, "resolve-dispute", body),

    runnerProfile: () => get("/runners/me", RunnerProfileDtoSchema),
    setRunnerOnline: (isOnline: boolean) => put("/runners/me/status", RunnerProfileDtoSchema, { isOnline }),
    setRunnerLocation: (lat: number, lng: number) => put("/runners/me/location", RunnerProfileDtoSchema, { lat, lng }),

    panic: (body: PanicBody) => post("/panic", PanicDtoSchema, body),

    /** Live updates for a job over Server-Sent Events. Returns a function that closes the stream. */
    streamJob(id: string, onEvent: (e: JobStreamEvent) => void, onError?: () => void): () => void {
      const token = getToken?.() ?? "";
      const source = new EventSource(`${root}/jobs/${id}/stream?access_token=${encodeURIComponent(token)}`);
      source.onmessage = (m) => {
        const parsed = JobStreamEventSchema.safeParse(JSON.parse(m.data));
        if (parsed.success) onEvent(parsed.data);
      };
      source.onerror = () => onError?.();
      return () => source.close();
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
