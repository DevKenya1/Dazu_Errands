import type { ErrandType, LatLng } from "../../domain/constants";
import type { Job } from "../../domain/entities";
import { quoteErrand } from "../../domain/pricing";
import type { AppDeps } from "../deps";
import { jobTopic } from "../ports/providers";
import type { Repositories } from "../ports/repositories";
import { holdInTx } from "./ledgerOps";
import { dispatchJob } from "../usecases/dispatch";

export interface AddressInput extends LatLng {
  landmark: string;
  receiverName?: string;
  receiverPhone?: string;
}

/** An errand as the customer describes it. Stored with the payment intent until the payment succeeds. */
export interface Errand {
  errandType: ErrandType;
  description: string;
  contents?: string;
  pickup: AddressInput;
  dropoff: AddressInput;
  declaredValueKes: number;
}

/**
 * Creates the job, its audit event and the escrow hold inside the caller's transaction.
 * Called only once the customer's payment has succeeded.
 */
export async function createJobInTx(
  deps: AppDeps,
  r: Repositories,
  input: { jobId: string; customerId: string; errand: Errand; providerRef: string | null },
): Promise<Job> {
  const { ids, clock } = deps;
  const { errand } = input;
  const quote = quoteErrand(errand.errandType, errand.pickup, errand.dropoff);
  const pickup = await r.addresses.create({ id: ids.newId(), ownerId: input.customerId, ...errand.pickup });
  const dropoff = await r.addresses.create({ id: ids.newId(), ownerId: input.customerId, ...errand.dropoff });
  const job = await r.jobs.create({
    id: input.jobId,
    customerId: input.customerId,
    errandType: errand.errandType,
    description: errand.description,
    contents: errand.contents?.trim() || null,
    pickupAddressId: pickup.id,
    dropoffAddressId: dropoff.id,
    distanceKm: quote.distanceKm,
    priceKes: quote.priceKes,
    platformFeeKes: quote.platformFeeKes,
    declaredValueKes: errand.declaredValueKes,
    receiverPin: ids.newDigits(4),
    paymentRef: input.providerRef,
  });
  await r.jobs.addEvent({
    jobId: job.id,
    action: "CREATE",
    fromStatus: null,
    toStatus: "REQUESTED",
    actorRole: "CUSTOMER",
    actorId: input.customerId,
    metadata: { priceKes: quote.priceKes },
    at: clock.now(),
  });
  await holdInTx(r, { id: job.id, customerId: input.customerId, runnerId: null, priceKes: quote.priceKes, platformFeeKes: quote.platformFeeKes }); // HoldPayment
  return job;
}

/** After the commit: tell watchers the job exists and offer it to the nearest eligible runner. */
export async function afterJobCreated(deps: AppDeps, jobId: string): Promise<Job> {
  deps.events.publish(jobTopic(jobId), { type: "job.status", jobId, status: "REQUESTED", action: "CREATE", at: deps.clock.now().toISOString() });
  return dispatchJob(deps, jobId);
}
