import { z } from "zod";
import {
  API_PREFIX,
  AdminRunnerListSchema,
  CircleDtoSchema,
  CircleListSchema,
  FavouriteListSchema,
  AdminVerificationListSchema,
  AuthResponseSchema,
  ComplaintDtoSchema,
  ComplaintListSchema,
  PanicAlertDtoSchema,
  PanicAlertListSchema,
  ReviewResultSchema,
  CreatedDtoSchema,
  EarningsDtoSchema,
  ErrorResponseSchema,
  HealthResponseSchema,
  JobDtoSchema,
  JobEventsResponseSchema,
  JobListResponseSchema,
  JobPhotoDtoSchema,
  JobStreamEventSchema,
  PaymentIntentDtoSchema,
  PublicTrackingDtoSchema,
  QuoteDtoSchema,
  ShareLinkDtoSchema,
  UploadDtoSchema,
  VerificationDtoSchema,
  VerificationListSchema,
  RequestOtpResponseSchema,
  RunnerProfileDtoSchema,
  UserDtoSchema,
  type AdvanceBody,
  type AddCircleMemberBody,
  type AttachPhotoBody,
  type PanicActionBody,
  type ResolveComplaintBody,
  type ReviewVerificationBody,
  type ComplaintBody,
  type CreateJobBody,
  type DemoResolveBody,
  type FilePurpose,
  type DeliverBody,
  type JobStreamEvent,
  type PanicBody,
  type QuoteBody,
  type RatingBody,
  type ReasonBody,
  type RequestOtpBody,
  type SubmitVerificationBody,
  type ResolveDisputeBody,
  type VerifyOtpBody,
} from "@dazu/shared";

/**
 * Typed client for the Dazu REST API. It is a pure HTTP client: it knows the URLs and the
 * request/response shapes from @dazu/shared, and nothing about the database.
 * The same file works unchanged in a React Native / Expo app (only getToken differs).
 */

/** Turns the server's error object into one readable sentence (validation errors list what was wrong). */
function describeError(e: { code: string; message: string; details?: unknown }): string {
  if (e.code === "VALIDATION_ERROR" && Array.isArray(e.details) && e.details.length > 0) {
    const first = e.details[0] as { path?: string; message?: string };
    const field = (first.path ?? "").split("/").filter(Boolean).slice(-1)[0];
    return field ? `${field}: ${first.message}` : (first.message ?? e.message);
  }
  return e.message;
}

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
      throw new ApiError(res.status, parsed.success ? parsed.data.error.code : "HTTP_ERROR", parsed.success ? describeError(parsed.data.error) : `Request failed (${res.status})`);
    }
    return schema.parse(json);
  }

  /** Multipart upload (photos and documents). `purpose` must come before the file in the form. */
  async function upload(purpose: FilePurpose, file: Blob, filename: string) {
    const token = getToken?.();
    const form = new FormData();
    form.append("purpose", purpose);
    form.append("file", file, filename);
    let res: Response;
    try {
      res = await (fetchImpl ?? fetch)(`${root}/uploads`, { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body: form });
    } catch {
      throw new ApiError(0, "NETWORK", "Cannot reach the server. Check your connection.");
    }
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const parsed = ErrorResponseSchema.safeParse(json);
      throw new ApiError(res.status, parsed.success ? parsed.data.error.code : "HTTP_ERROR", parsed.success ? parsed.data.error.message : `Upload failed (${res.status})`);
    }
    return UploadDtoSchema.parse(json);
  }

  /** Download a private file (needs the auth header, so we fetch it and hand back a Blob for <img>). */
  async function fileBlob(id: string): Promise<Blob> {
    const token = getToken?.();
    const res = await (fetchImpl ?? fetch)(`${root}/files/${id}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new ApiError(res.status, "FILE", "Could not load the file");
    return res.blob();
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

    myVerifications: () => get("/runners/me/verifications", VerificationListSchema),
    submitVerification: (body: SubmitVerificationBody) => post("/runners/me/verifications", VerificationDtoSchema, body),
    earnings: () => get("/runners/me/earnings", EarningsDtoSchema),
    runnerProfile: () => get("/runners/me", RunnerProfileDtoSchema),
    setRunnerOnline: (isOnline: boolean) => put("/runners/me/status", RunnerProfileDtoSchema, { isOnline }),
    setRunnerLocation: (lat: number, lng: number) => put("/runners/me/location", RunnerProfileDtoSchema, { lat, lng }),

    adminVerifications: () => get("/admin/verifications", AdminVerificationListSchema),
    reviewVerification: (id: string, body: ReviewVerificationBody) => post(`/admin/verifications/${id}/review`, ReviewResultSchema, body),
    adminRunners: () => get("/admin/runners", AdminRunnerListSchema),
    adminJobs: (scope: "active" | "disputed" | "all" = "active") => get(`/admin/jobs?scope=${scope}`, JobListResponseSchema),
    adminPanic: (all = false) => get(`/admin/panic?all=${all}`, PanicAlertListSchema),
    updatePanic: (id: string, body: PanicActionBody) => post(`/admin/panic/${id}`, PanicAlertDtoSchema, body),
    adminComplaints: () => get("/admin/complaints", ComplaintListSchema),
    resolveComplaint: (id: string, body: ResolveComplaintBody) => post(`/admin/complaints/${id}/resolve`, ComplaintDtoSchema, body),
    dispatchJob: (id: string) => job(id, "dispatch"),
    resetDemo: () => post("/admin/demo/reset", z.object({ ok: z.literal(true) })),

    favourites: () => get("/favourites", FavouriteListSchema),
    addFavourite: (runnerId: string) => post("/favourites", z.object({ ok: z.literal(true) }), { runnerId }),
    removeFavourite: (runnerId: string) => request("DELETE", `/favourites/${runnerId}`, z.object({ ok: z.literal(true) })),
    circles: () => get("/circles", CircleListSchema),
    createCircle: (name: string) => post("/circles", CircleDtoSchema, { name }),
    addCircleMember: (id: string, body: AddCircleMemberBody) => post(`/circles/${id}/members`, CircleDtoSchema, body),
    removeCircleMember: (id: string, userId: string) => request("DELETE", `/circles/${id}/members/${userId}`, CircleDtoSchema),

    panic: (body: PanicBody) => post("/panic", CreatedDtoSchema, body),

    checkout: (body: CreateJobBody) => post("/payments/checkout", PaymentIntentDtoSchema, body),
    paymentStatus: (id: string) => get(`/payments/${id}`, PaymentIntentDtoSchema),
    demoResolvePayment: (id: string, body: DemoResolveBody) => post(`/payments/${id}/demo-resolve`, PaymentIntentDtoSchema, body),

    shareJob: (id: string) => post(`/jobs/${id}/share`, ShareLinkDtoSchema),
    stopSharing: (id: string) => request("DELETE", `/jobs/${id}/share`, z.object({ ok: z.literal(true) })),
    publicTracking: (token: string) => get(`/public/track/${token}`, PublicTrackingDtoSchema),
    rateJob: (id: string, body: RatingBody) => post(`/jobs/${id}/rating`, CreatedDtoSchema, body),
    reportProblem: (id: string, body: ComplaintBody) => post(`/jobs/${id}/complaints`, CreatedDtoSchema, body),

    upload,
    fileBlob,
    attachPhoto: (jobId: string, body: AttachPhotoBody) => post(`/jobs/${jobId}/photos`, JobPhotoDtoSchema, body),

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
