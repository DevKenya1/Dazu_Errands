import { z } from "zod";
import {
  VerificationTypeSchema,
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
  /** What is being carried or bought, e.g. "Laptop in a black bag". Shown to the runner. */
  contents: z.string().trim().max(300).optional(),
  pickup: AddressInputSchema,
  dropoff: AddressInputSchema,
  /** Value of the goods in KES. KES 10,000 or more means only tier 3 runners are offered the job. */
  declaredValueKes: z.number().int().min(0).max(1_000_000).default(0),
});
export type CreateJobBody = z.input<typeof CreateJobBodySchema>;

export const PhotoKindSchema = z.enum(["PICKUP", "DROPOFF"]);
export type PhotoKind = z.infer<typeof PhotoKindSchema>;

export const JobPhotoDtoSchema = z.object({ kind: PhotoKindSchema, fileId: z.string(), createdAt: z.string() });
export type JobPhotoDto = z.infer<typeof JobPhotoDtoSchema>;

export const RunnerSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  tier: z.number().int().min(0).max(3),
  /** Last known position, only while the job is under way. */
  location: z.object({ lat: z.number(), lng: z.number(), at: z.string() }).nullable(),
});
export type RunnerSummary = z.infer<typeof RunnerSummarySchema>;

export const JobDtoSchema = z.object({
  id: z.string(),
  status: JobStatusSchema,
  errandType: ErrandTypeSchema,
  description: z.string(),
  contents: z.string().nullable(),
  customerId: z.string(),
  customerName: z.string(),
  runnerId: z.string().nullable(),
  /** The runner doing the job (name and verification tier), once accepted. */
  runner: RunnerSummarySchema.nullable(),
  /** Photo proof taken by the runner at pickup and drop-off. */
  photos: z.array(JobPhotoDtoSchema),
  /** The customer's rating of this job, if given. */
  rating: z.object({ stars: z.number().int(), comment: z.string().nullable() }).nullable(),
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

// ---------- Payments (checkout) ----------

export const PaymentStatusSchema = z.enum(["PENDING", "SUCCEEDED", "FAILED"]);
export const PaymentIntentDtoSchema = z.object({
  id: z.string(),
  status: PaymentStatusSchema,
  amountKes: z.number().int(),
  /** Set once the payment succeeded and the job was created. */
  jobId: z.string().nullable(),
  failureReason: z.string().nullable(),
  /** True when the server offers the demo panel (approve / decline the mock M-Pesa prompt). */
  demo: z.boolean(),
});
export type PaymentIntentDto = z.infer<typeof PaymentIntentDtoSchema>;
export const DemoResolveBodySchema = z.object({ outcome: z.enum(["approve", "decline"]) });
export type DemoResolveBody = z.input<typeof DemoResolveBodySchema>;

// ---------- Sharing, rating, problems ----------

export const ShareLinkDtoSchema = z.object({
  token: z.string(),
  /** Path on the website, e.g. /track/abc123. Prefix with the site address to share it. */
  path: z.string(),
  expiresAt: z.string(),
});
export type ShareLinkDto = z.infer<typeof ShareLinkDtoSchema>;

export const PublicTrackingDtoSchema = z.object({
  status: JobStatusSchema,
  errandType: ErrandTypeSchema,
  customerFirstName: z.string(),
  pickupLandmark: z.string(),
  dropoffLandmark: z.string(),
  pickup: LatLngSchema,
  dropoff: LatLngSchema,
  runner: z.object({ firstName: z.string(), tier: z.number().int() }).nullable(),
  /** Only while the job is active. */
  runnerLocation: z.object({ lat: z.number(), lng: z.number(), at: z.string() }).nullable(),
  timeline: z.array(z.object({ status: JobStatusSchema, at: z.string() })),
  updatedAt: z.string(),
});
export type PublicTrackingDto = z.infer<typeof PublicTrackingDtoSchema>;

export const RatingBodySchema = z.object({
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).optional(),
});
export type RatingBody = z.input<typeof RatingBodySchema>;

export const COMPLAINT_CATEGORIES = ["LATE", "DAMAGED_ITEM", "NOT_DELIVERED", "RUDE_OR_UNSAFE", "WRONG_CHARGE", "OTHER"] as const;
export const ComplaintCategorySchema = z.enum(COMPLAINT_CATEGORIES);
export const ComplaintBodySchema = z.object({
  category: ComplaintCategorySchema,
  description: z.string().trim().min(3).max(1000),
  /** Also freeze the payment until an admin decides (only possible while the job is under way or just delivered). */
  holdPayment: z.boolean().default(false),
});
export type ComplaintBody = z.input<typeof ComplaintBodySchema>;
export const ComplaintDtoSchema = z.object({
  id: z.string(),
  jobId: z.string(),
  category: z.string(),
  description: z.string(),
  status: z.string(),
  resolution: z.string().nullable(),
  filedByName: z.string(),
  createdAt: z.string(),
});
export type ComplaintDto = z.infer<typeof ComplaintDtoSchema>;

// ---------- Uploads (photos and documents) ----------

export const FILE_PURPOSES = ["ID_CHECK", "SELFIE", "POLICE_CLEARANCE", "GUARANTOR_DOC", "PICKUP_PHOTO", "DROPOFF_PHOTO"] as const;
export const FilePurposeSchema = z.enum(FILE_PURPOSES);
export type FilePurpose = z.infer<typeof FilePurposeSchema>;
export const UploadDtoSchema = z.object({ id: z.string(), purpose: FilePurposeSchema, mime: z.string(), sizeBytes: z.number() });
export type UploadDto = z.infer<typeof UploadDtoSchema>;
export const AttachPhotoBodySchema = z.object({ kind: PhotoKindSchema, fileId: z.string() });
export type AttachPhotoBody = z.input<typeof AttachPhotoBodySchema>;
// ---------- Runner verification and earnings ----------

export const VERIFICATION_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export const VerificationStatusSchema = z.enum(VERIFICATION_STATUSES);

export const GuarantorDetailsSchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: PhoneSchema,
  relationship: z.string().trim().min(2).max(40),
});
export type GuarantorDetails = z.infer<typeof GuarantorDetailsSchema>;
/** How guarantor details are returned (the phone is already normalised). */
export const GuarantorDtoSchema = z.object({ name: z.string(), phone: z.string(), relationship: z.string() });

/** ID, selfie and police clearance need an uploaded file; the guarantor needs their details. */
export const SubmitVerificationBodySchema = z
  .object({ type: VerificationTypeSchema, fileId: z.string().optional(), details: GuarantorDetailsSchema.optional() })
  .refine((b) => (b.type === "GUARANTOR" ? !!b.details : !!b.fileId), { message: "Attach the document, or the guarantor's details" });
export type SubmitVerificationBody = z.input<typeof SubmitVerificationBodySchema>;

export const VerificationDtoSchema = z.object({
  id: z.string(),
  type: VerificationTypeSchema,
  status: VerificationStatusSchema,
  notes: z.string().nullable(),
  fileId: z.string().nullable(),
  details: GuarantorDtoSchema.nullable(),
  createdAt: z.string(),
});
export type VerificationDto = z.infer<typeof VerificationDtoSchema>;
export const VerificationListSchema = z.object({ verifications: z.array(VerificationDtoSchema) });

export const EarningsDtoSchema = z.object({
  totalKes: z.number().int(),
  completedJobs: z.number().int(),
  items: z.array(z.object({ jobId: z.string(), description: z.string(), amountKes: z.number().int(), at: z.string() })),
});
export type EarningsDto = z.infer<typeof EarningsDtoSchema>;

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
/** Generic "this was created" acknowledgement. */
export const CreatedDtoSchema = z.object({ id: z.string(), status: z.string(), createdAt: z.string() });
export type CreatedDto = z.infer<typeof CreatedDtoSchema>;
export const PanicDtoSchema = z.object({ id: z.string(), status: z.string(), createdAt: z.string() });
export type PanicDto = z.infer<typeof PanicDtoSchema>;

// ---------- Realtime (Server-Sent Events) ----------

export const JobStreamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("job.status"), jobId: z.string(), status: JobStatusSchema, action: z.string(), at: z.string() }),
  z.object({ type: z.literal("runner.location"), jobId: z.string(), lat: z.number(), lng: z.number(), at: z.string() }),
  z.object({ type: z.literal("panic"), jobId: z.string(), userId: z.string(), at: z.string() }),
]);
export type JobStreamEvent = z.infer<typeof JobStreamEventSchema>;


// ---------- Admin ----------

export const AdminVerificationDtoSchema = VerificationDtoSchema.extend({
  runner: z.object({ id: z.string(), name: z.string(), phone: z.string(), tier: z.number().int() }),
});
export type AdminVerificationDto = z.infer<typeof AdminVerificationDtoSchema>;
export const AdminVerificationListSchema = z.object({ verifications: z.array(AdminVerificationDtoSchema) });

export const ReviewVerificationBodySchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  notes: z.string().trim().max(300).optional(),
});
export type ReviewVerificationBody = z.input<typeof ReviewVerificationBodySchema>;
export const ReviewResultSchema = z.object({ verification: AdminVerificationDtoSchema, tier: z.number().int().min(0).max(3) });
export type ReviewResult = z.infer<typeof ReviewResultSchema>;

export const AdminRunnerDtoSchema = z.object({
  userId: z.string(),
  name: z.string(),
  phone: z.string(),
  tier: z.number().int(),
  isOnline: z.boolean(),
  lastLocation: LatLngSchema.nullable(),
  lastLocationAt: z.string().nullable(),
});
export type AdminRunnerDto = z.infer<typeof AdminRunnerDtoSchema>;
export const AdminRunnerListSchema = z.object({ runners: z.array(AdminRunnerDtoSchema) });

export const PANIC_STATUSES = ["ACTIVE", "ACKNOWLEDGED", "RESOLVED", "FALSE_ALARM"] as const;
export const PanicStatusSchema = z.enum(PANIC_STATUSES);
export const PanicAlertDtoSchema = z.object({
  id: z.string(),
  status: PanicStatusSchema,
  user: z.object({ id: z.string(), name: z.string(), phone: z.string(), role: RoleSchema }),
  jobId: z.string().nullable(),
  location: LatLngSchema.nullable(),
  createdAt: z.string(),
  acknowledgedAt: z.string().nullable(),
  resolvedAt: z.string().nullable(),
});
export type PanicAlertDto = z.infer<typeof PanicAlertDtoSchema>;
export const PanicAlertListSchema = z.object({ alerts: z.array(PanicAlertDtoSchema) });
export const PanicActionBodySchema = z.object({ status: z.enum(["ACKNOWLEDGED", "RESOLVED", "FALSE_ALARM"]) });
export type PanicActionBody = z.input<typeof PanicActionBodySchema>;

export const ComplaintListSchema = z.object({ complaints: z.array(ComplaintDtoSchema) });
export const ResolveComplaintBodySchema = z.object({
  status: z.enum(["RESOLVED", "REJECTED"]),
  resolution: z.string().trim().max(500).optional(),
});
export type ResolveComplaintBody = z.input<typeof ResolveComplaintBodySchema>;

export const AdminJobsQuerySchema = z.object({ scope: z.enum(["active", "disputed", "all"]).default("active") });

// ---------- Favourites and household circles ----------

export const FavouriteRunnerDtoSchema = z.object({ runnerId: z.string(), name: z.string(), tier: z.number().int() });
export type FavouriteRunnerDto = z.infer<typeof FavouriteRunnerDtoSchema>;
export const FavouriteListSchema = z.object({ favourites: z.array(FavouriteRunnerDtoSchema) });
export const AddFavouriteBodySchema = z.object({ runnerId: z.string() });

export const CircleMemberDtoSchema = z.object({ userId: z.string(), name: z.string(), phone: z.string(), relation: z.string().nullable() });
export const CircleDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  ownerId: z.string(),
  members: z.array(CircleMemberDtoSchema),
});
export type CircleDto = z.infer<typeof CircleDtoSchema>;
export const CircleListSchema = z.object({ circles: z.array(CircleDtoSchema) });
export const CreateCircleBodySchema = z.object({ name: z.string().trim().min(2).max(60) });
export const AddCircleMemberBodySchema = z.object({ phone: PhoneSchema, relation: z.string().trim().max(40).optional() });
export type AddCircleMemberBody = z.input<typeof AddCircleMemberBodySchema>;