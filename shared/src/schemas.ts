import { z } from "zod";
import {
  DisputeOutcomeSchema,
  ErrandTypeSchema,
  JobStatusSchema,
  RoleSchema,
  RunnerProgressActionSchema,
} from "./enums";
import { normalizeKenyanPhone } from "./phone";

// API request/response shapes. Backend validates with these; frontend (and a future
// Expo app) parses responses with them. Dates travel as ISO-8601 strings.

// ---------- Building blocks ----------

/** A Kenyan phone in any common format; parsed to +254XXXXXXXXX. */
export const PhoneSchema = z
  .string()
  .transform((v, ctx) => {
    const p = normalizeKenyanPhone(v);
    if (!p) {
      ctx.issues.push({ code: "custom", message: "Enter a Kenyan mobile number, e.g. 0712 345 678", input: v });
      return z.NEVER;
    }
    return p;
  })
  .meta({ example: "+254712345678", description: "Kenyan mobile number; 07.., 254.. and +254.. are accepted" });

export const LatLngSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type LatLng = z.infer<typeof LatLngSchema>;

export const Pin4Schema = z.string().regex(/^\d{4}$/, "PIN must be 4 digits");

export const ErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

// ---------- Health ----------

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  version: z.string(),
  time: z.string(),
  database: z.enum(["up", "down", "not_checked"]),
  /** True when the server runs in DEMO_MODE (codes shown on screen, demo tools enabled). */
  demoMode: z.boolean(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

// ---------- Auth ----------

export const UserDtoSchema = z.object({
  id: z.string(),
  role: RoleSchema,
  name: z.string(),
  phone: z.string(),
});
export type UserDto = z.infer<typeof UserDtoSchema>;

export const RequestOtpBodySchema = z.object({ phone: PhoneSchema });
export type RequestOtpBody = z.input<typeof RequestOtpBodySchema>;
export const RequestOtpResponseSchema = z.object({
  sent: z.literal(true),
  expiresInSeconds: z.number(),
  /** Only present when the server runs with DEMO_MODE=true, so testers can read the code on screen. */
  demoCode: z.string().optional(),
});
export type RequestOtpResponse = z.infer<typeof RequestOtpResponseSchema>;

export const VerifyOtpBodySchema = z.object({
  phone: PhoneSchema,
  code: z.string().regex(/^\d{6}$/, "Code is 6 digits"),
  /** Only used the first time a phone number signs in. Admins cannot self-register. */
  role: z.enum(["CUSTOMER", "RUNNER"]).default("CUSTOMER"),
  name: z.string().trim().min(2).max(80).optional(),
});
export type VerifyOtpBody = z.input<typeof VerifyOtpBodySchema>;
export const AuthResponseSchema = z.object({ token: z.string(), user: UserDtoSchema });
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

// ---------- Quotes and jobs ----------

export const QuoteBodySchema = z.object({
  errandType: ErrandTypeSchema,
  pickup: LatLngSchema,
  dropoff: LatLngSchema,
});
export type QuoteBody = z.input<typeof QuoteBodySchema>;
export const QuoteDtoSchema = z.object({
  errandType: ErrandTypeSchema,
  distanceKm: z.number(),
  priceKes: z.number().int(),
});
export type QuoteDto = z.infer<typeof QuoteDtoSchema>;

export const AddressInputSchema = LatLngSchema.extend({
  landmark: z.string().trim().min(3).max(200).meta({ example: "Opposite Sarit Centre, green gate" }),
  receiverName: z.string().trim().max(80).optional(),
  receiverPhone: PhoneSchema.optional(),
});
export type AddressInput = z.input<typeof AddressInputSchema>;

export const AddressDtoSchema = LatLngSchema.extend({
  id: z.string(),
  landmark: z.string(),
  receiverName: z.string().nullable(),
  receiverPhone: z.string().nullable(),
});
export type AddressDto = z.infer<typeof AddressDtoSchema>;

export const CreateJobBodySchema = z.object({
  errandType: ErrandTypeSchema,
  description: z.string().trim().min(3).max(500),
  pickup: AddressInputSchema,
  dropoff: AddressInputSchema,
  /** Value of the goods in KES. KES 10,000 or more means only tier 3 runners are offered the job. */
  declaredValueKes: z.number().int().min(0).max(1_000_000).default(0),
});
export type CreateJobBody = z.input<typeof CreateJobBodySchema>;

export const JobDtoSchema = z.object({
  id: z.string(),
  status: JobStatusSchema,
  errandType: ErrandTypeSchema,
  description: z.string(),
  customerId: z.string(),
  runnerId: z.string().nullable(),
  offeredRunnerId: z.string().nullable(),
  offerExpiresAt: z.string().nullable(),
  pickup: AddressDtoSchema,
  dropoff: AddressDtoSchema,
  distanceKm: z.number(),
  priceKes: z.number().int(),
  declaredValueKes: z.number().int(),
  /** Only included for the customer who owns the job (they give it to the receiver). */
  receiverPin: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type JobDto = z.infer<typeof JobDtoSchema>;

export const JobListResponseSchema = z.object({ jobs: z.array(JobDtoSchema) });
export type JobListResponse = z.infer<typeof JobListResponseSchema>;

export const JobEventDtoSchema = z.object({
  id: z.string(),
  action: z.string(),
  fromStatus: JobStatusSchema.nullable(),
  toStatus: JobStatusSchema,
  actorRole: z.string(),
  actorId: z.string().nullable(),
  createdAt: z.string(),
});
export type JobEventDto = z.infer<typeof JobEventDtoSchema>;
export const JobEventsResponseSchema = z.object({ events: z.array(JobEventDtoSchema) });

export const AdvanceBodySchema = z.object({ action: RunnerProgressActionSchema });
export type AdvanceBody = z.input<typeof AdvanceBodySchema>;
export const DeliverBodySchema = z.object({ pin: Pin4Schema });
export type DeliverBody = z.input<typeof DeliverBodySchema>;
export const ReasonBodySchema = z.object({ reason: z.string().trim().max(500).optional() });
export type ReasonBody = z.input<typeof ReasonBodySchema>;
export const ResolveDisputeBodySchema = z.object({ outcome: DisputeOutcomeSchema });
export type ResolveDisputeBody = z.input<typeof ResolveDisputeBodySchema>;

// ---------- Runners ----------

export const RunnerStatusBodySchema = z.object({ isOnline: z.boolean() });
export const RunnerLocationBodySchema = LatLngSchema;
export const RunnerProfileDtoSchema = z.object({
  userId: z.string(),
  tier: z.number().int().min(0).max(3),
  isOnline: z.boolean(),
  lastLocation: LatLngSchema.nullable(),
});
export type RunnerProfileDto = z.infer<typeof RunnerProfileDtoSchema>;

// ---------- Safety ----------

export const PanicBodySchema = z.object({
  jobId: z.string().optional(),
  location: LatLngSchema.optional(),
});
export type PanicBody = z.input<typeof PanicBodySchema>;
export const PanicDtoSchema = z.object({ id: z.string(), status: z.string(), createdAt: z.string() });
export type PanicDto = z.infer<typeof PanicDtoSchema>;

// ---------- Realtime (Server-Sent Events) ----------

export const JobStreamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("job.status"), jobId: z.string(), status: JobStatusSchema, action: z.string(), at: z.string() }),
  z.object({ type: z.literal("runner.location"), jobId: z.string(), lat: z.number(), lng: z.number(), at: z.string() }),
  z.object({ type: z.literal("panic"), jobId: z.string(), userId: z.string(), at: z.string() }),
]);
export type JobStreamEvent = z.infer<typeof JobStreamEventSchema>;
