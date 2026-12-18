import type { Actor, ErrandType, LatLng } from "../../domain/constants";
import type { Job } from "../../domain/entities";
import { quoteErrand, type PriceQuote } from "../../domain/pricing";
import type { AppDeps } from "../deps";
import { AppError, forbidden, notFound } from "../errors";
import { jobTopic } from "../ports/providers";
import { holdInTx } from "../services/ledgerOps";
import { dispatchJob } from "./dispatch";

export interface AddressInput extends LatLng {
  landmark: string;
  receiverName?: string;
  receiverPhone?: string;
}

export class GetQuote {
  execute(input: { errandType: ErrandType; pickup: LatLng; dropoff: LatLng }): PriceQuote {
    return quoteErrand(input.errandType, input.pickup, input.dropoff);
  }
}

/**
 * Customer asks for an errand: price it, take the payment, create the job, hold the money in escrow,
 * and offer it to the nearest eligible runner.
 */
export class RequestErrand {
  constructor(private deps: AppDeps) {}

  async execute(input: {
    actor: Actor;
    errandType: ErrandType;
    description: string;
    pickup: AddressInput;
    dropoff: AddressInput;
    declaredValueKes: number;
  }): Promise<Job> {
    const { uow, ids, payments, events, clock } = this.deps;
    if (input.actor.role !== "CUSTOMER" || !input.actor.userId) throw forbidden("Only customers can request errands");

    const customer = await uow.run((r) => r.users.findById(input.actor.userId!));
    if (!customer) throw notFound("Customer");

    const quote = quoteErrand(input.errandType, input.pickup, input.dropoff);
    const jobId = ids.newId();

    // Ask for the money first. A real M-Pesa STK push is asynchronous; the mock settles immediately.
    const payment = await payments.requestPayment({ phone: customer.phone, amountKes: quote.priceKes, reference: jobId });
    if (payment.status !== "SUCCEEDED") throw new AppError("PAYMENT_FAILED", "PAYMENT_FAILED", "Payment was not completed");

    try {
      await uow.run(async (r) => {
        const pickup = await r.addresses.create({ id: ids.newId(), ownerId: customer.id, ...input.pickup });
        const dropoff = await r.addresses.create({ id: ids.newId(), ownerId: customer.id, ...input.dropoff });
        await r.jobs.create({
          id: jobId,
          customerId: customer.id,
          errandType: input.errandType,
          description: input.description,
          pickupAddressId: pickup.id,
          dropoffAddressId: dropoff.id,
          distanceKm: quote.distanceKm,
          priceKes: quote.priceKes,
          platformFeeKes: quote.platformFeeKes,
          declaredValueKes: input.declaredValueKes,
          receiverPin: ids.newDigits(4),
          paymentRef: payment.providerRef,
        });
        await r.jobs.addEvent({
          jobId,
          action: "CREATE",
          fromStatus: null,
          toStatus: "REQUESTED",
          actorRole: "CUSTOMER",
          actorId: customer.id,
          metadata: { priceKes: quote.priceKes },
          at: clock.now(),
        });
        await holdInTx(r, { id: jobId, customerId: customer.id, runnerId: null, ...quote }); // HoldPayment
      });
    } catch (e) {
      await payments.refund(payment.providerRef, quote.priceKes).catch(() => undefined); // don't keep money for a job that wasn't created
      throw e;
    }

    events.publish(jobTopic(jobId), { type: "job.status", jobId, status: "REQUESTED", action: "CREATE", at: clock.now().toISOString() });
    return dispatchJob(this.deps, jobId); // offer it straight away; returns the latest state
  }
}
