import type { Actor, ErrandType, LatLng } from "../../domain/constants";
import type { Job } from "../../domain/entities";
import { quoteErrand, type PriceQuote } from "../../domain/pricing";
import type { AppDeps } from "../deps";
import { AppError, forbidden, notFound } from "../errors";
import { afterJobCreated, createJobInTx, type Errand } from "../services/createJob";

export class GetQuote {
  execute(input: { errandType: ErrandType; pickup: LatLng; dropoff: LatLng }): PriceQuote {
    return quoteErrand(input.errandType, input.pickup, input.dropoff);
  }
}

/**
 * Customer asks for an errand and pays in one step (the payment provider must settle immediately).
 * The website uses the two-step checkout in checkout.ts instead, which waits for the M-Pesa approval.
 */
export class RequestErrand {
  constructor(private deps: AppDeps) {}

  async execute(input: { actor: Actor } & Errand): Promise<Job> {
    const { uow, ids, payments } = this.deps;
    if (input.actor.role !== "CUSTOMER" || !input.actor.userId) throw forbidden("Only customers can request errands");
    const { actor, ...errand } = input;

    const customer = await uow.run((r) => r.users.findById(actor.userId!));
    if (!customer) throw notFound("Customer");

    const quote = quoteErrand(errand.errandType, errand.pickup, errand.dropoff);
    const jobId = ids.newId();
    const payment = await payments.requestPayment({ phone: customer.phone, amountKes: quote.priceKes, reference: jobId });
    if (payment.status !== "SUCCEEDED") throw new AppError("PAYMENT_FAILED", "PAYMENT_FAILED", "Payment was not completed");

    try {
      await uow.run((r) => createJobInTx(this.deps, r, { jobId, customerId: customer.id, errand, providerRef: payment.providerRef }));
    } catch (e) {
      await payments.refund(payment.providerRef, quote.priceKes).catch(() => undefined); // don't keep money for a job that wasn't created
      throw e;
    }
    return afterJobCreated(this.deps, jobId); // offered straight away; returns the latest state
  }
}
