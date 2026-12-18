import type { AddressDto, JobDto, JobEventDto, PanicDto, RunnerProfileDto, UserDto } from "@dazu/shared";
import type { Actor } from "../../domain/constants";
import type { Address, Job, JobEvent, PanicAlert, RunnerProfile, User } from "../../domain/entities";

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
export function toJobDto(job: Job, viewer: Actor): JobDto {
  return {
    id: job.id,
    status: job.status,
    errandType: job.errandType,
    description: job.description,
    customerId: job.customerId,
    runnerId: job.runnerId,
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

export const toPanicDto = (p: PanicAlert): PanicDto => ({ id: p.id, status: p.status, createdAt: p.createdAt.toISOString() });
