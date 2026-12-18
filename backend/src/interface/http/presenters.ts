import type {
  AddressDto,
  CreatedDto,
  JobDto,
  JobEventDto,
  PaymentIntentDto,
  PublicTrackingDto,
  RunnerProfileDto,
  UserDto,
} from "@dazu/shared";
import type { Actor } from "../../domain/constants";
import type { Address, JobEvent, PanicAlert, PaymentIntent, RunnerProfile, User } from "../../domain/entities";
import type { JobView } from "../../application/usecases/describe";
import type { PublicTracking } from "../../application/usecases/tracking";

// Domain objects -> API shapes defined in @dazu/shared.

export const toUserDto = (u: User): UserDto => ({ id: u.id, role: u.role, name: u.name, phone: u.phone });

const toAddressDto = (a: Address): AddressDto => ({
  id: a.id,
  lat: a.lat,
  lng: a.lng,
  landmark: a.landmark,
  receiverName: a.receiverName,
  receiverPhone: a.receiverPhone,
});

/** The receiver PIN is only shown to the customer who owns the job. Runners must get it from the receiver. */
export function toJobDto({ job, customerName, runner, photos, rating }: JobView, viewer: Actor): JobDto {
  return {
    id: job.id,
    status: job.status,
    errandType: job.errandType,
    description: job.description,
    contents: job.contents,
    customerId: job.customerId,
    customerName,
    runnerId: job.runnerId,
    runner: runner && { ...runner, location: runner.location && { ...runner.location, at: runner.location.at.toISOString() } },
    photos: photos.map((p) => ({ kind: p.kind, fileId: p.fileId, createdAt: p.createdAt.toISOString() })),
    rating: rating ? { stars: rating.stars, comment: rating.comment } : null,
    offeredRunnerId: job.offeredRunnerId,
    offerExpiresAt: job.offerExpiresAt?.toISOString() ?? null,
    pickup: toAddressDto(job.pickup),
    dropoff: toAddressDto(job.dropoff),
    distanceKm: job.distanceKm,
    priceKes: job.priceKes,
    declaredValueKes: job.declaredValueKes,
    ...(viewer.role === "CUSTOMER" && viewer.userId === job.customerId ? { receiverPin: job.receiverPin } : {}),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

export const toJobEventDto = (e: JobEvent): JobEventDto => ({
  id: e.id,
  action: e.action,
  fromStatus: e.fromStatus,
  toStatus: e.toStatus,
  actorRole: e.actorRole,
  actorId: e.actorId,
  createdAt: e.createdAt.toISOString(),
});

export const toRunnerProfileDto = (p: RunnerProfile): RunnerProfileDto => ({
  userId: p.userId,
  tier: p.tier,
  isOnline: p.isOnline,
  lastLocation: p.lastLat !== null && p.lastLng !== null ? { lat: p.lastLat, lng: p.lastLng } : null,
});

export const toCreatedDto = (x: { id: string; status: string; createdAt: Date }): CreatedDto => ({
  id: x.id,
  status: x.status,
  createdAt: x.createdAt.toISOString(),
});

export const toPanicDto = (p: PanicAlert): CreatedDto => toCreatedDto(p);

export const toPaymentIntentDto = (i: PaymentIntent, demo: boolean): PaymentIntentDto => ({
  id: i.id,
  status: i.status,
  amountKes: i.amountKes,
  jobId: i.jobId,
  failureReason: i.failureReason,
  demo,
});

export const toPublicTrackingDto = (t: PublicTracking): PublicTrackingDto => ({
  status: t.status,
  errandType: t.errandType as PublicTrackingDto["errandType"],
  customerFirstName: t.customerFirstName,
  pickupLandmark: t.pickupLandmark,
  dropoffLandmark: t.dropoffLandmark,
  pickup: t.pickup,
  dropoff: t.dropoff,
  runner: t.runner,
  runnerLocation: t.runnerLocation ? { ...t.runnerLocation, at: t.runnerLocation.at.toISOString() } : null,
  timeline: t.timeline.map((e) => ({ status: e.status, at: e.at.toISOString() })),
  updatedAt: t.updatedAt.toISOString(),
});
