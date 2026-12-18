import type { Actor } from "../../domain/constants";
import type { PaymentIntent } from "../../domain/entities";
import { quoteErrand } from "../../domain/pricing";
import type { AppDeps } from "../deps";
import { AppError, forbidden, notFound } from "../errors";
import { afterJobCreated, createJobInTx, type Errand } from "../services/createJob";

/**
 * Two-step checkout, as with a real M-Pesa prompt:
 *   1. StartCheckout asks the customer to pay (STK push). Nothing is created yet.
 *   2. When the payment succeeds, the job is created, the money is held in escrow, and the job is offered.
 * The job state machine therefore never has an "unpaid" state.
 */

function requireCustomer(actor: Actor): string {
  if (actor.role !== "CUSTOMER" || !actor.userId) throw forbidden("Only customers can pay for errands");
  return actor.userId;
}

/** Settle an intent from a provider result. Safe to call many times: only the first success creates the job. */
export async function settleIntent(deps: AppDeps, intentId: string, outcome: "SUCCEEDED" | "FAILED", reason?: string): Promise<PaymentIntent> {
  const { uow, ids } = deps;
  const { intent, newJobId } = await uow.run(async (r) => {
    const intent = await r.payments.findById(intentId);
    if (!intent) throw notFound("Payment");
    if (intent.status !== "PENDING") return { intent, newJobId: null };

    if (outcome === "FAILED") {
      await r.payments.transition(intentId, "PENDING", { status: "FAILED", failureReason: reason ?? "The payment was declined" });
      return { intent: (await r.payments.findById(intentId))!, newJobId: null };
    }
    // Claim the success first; if someone else already did, do nothing (no duplicate job).
    if (!(await r.payments.transition(intentId, "PENDING", { status: "SUCCEEDED" }))) {
      return { intent: (await r.payments.findById(intentId))!, newJobId: null };
    }
    const job = await createJobInTx(deps, r, {
      jobId: ids.newId(),
      customerId: intent.customerId,
      errand: intent.payload as Errand,
      providerRef: intent.providerRef,
    });
    await r.payments.transition(intentId, "SUCCEEDED", { jobId: job.id });
    return { intent: (await r.payments.findById(intentId))!, newJobId: job.id };
  });
  if (newJobId) await afterJobCreated(deps, newJobId);
  return intent;
}

export class StartCheckout {
  constructor(private deps: AppDeps) {}

  async execute(input: { actor: Actor; errand: Errand }): Promise<PaymentIntent> {
    const { uow, ids, payments } = this.deps;
    const customerId = requireCustomer(input.actor);
    const customer = await uow.run((r) => r.users.findById(customerId));
    if (!customer) throw notFound("Customer");

    const quote = quoteErrand(input.errand.errandType, input.errand.pickup, input.errand.dropoff);
    const intentId = ids.newId();
    const payment = await payments.requestPayment({ phone: customer.phone, amountKes: quote.priceKes, reference: intentId });
    await uow.run((r) =>
      r.payments.create({ id: intentId, customerId, payload: input.errand, amountKes: quote.priceKes, providerRef: payment.providerRef }),
    );
    // Some providers settle at once (the mock in non-demo mode); others wait for the customer to approve on their phone.
    if (payment.status === "SUCCEEDED") return settleIntent(this.deps, intentId, "SUCCEEDED");
    if (payment.status === "FAILED") return settleIntent(this.deps, intentId, "FAILED");
    return (await uow.run((r) => r.payments.findById(intentId)))!;
  }
}

/** Customer's app polls this while the M-Pesa prompt is open. Asks the provider if still pending. */
export class GetPaymentIntent {
  constructor(private deps: AppDeps) {}

  async execute(input: { actor: Actor; intentId: string }): Promise<PaymentIntent> {
    const customerId = requireCustomer(input.actor);
    const { uow, payments } = this.deps;
    const intent = await uow.run((r) => r.payments.findById(input.intentId));
    if (!intent) throw notFound("Payment");
    if (intent.customerId !== customerId) throw forbidden("This is not your payment");
    if (intent.status !== "PENDING" || !intent.providerRef) return intent;

    const status = await payments.getStatus(intent.providerRef);
    if (status === "SUCCEEDED" || status === "FAILED") return settleIntent(this.deps, intent.id, status);
    return intent;
  }
}

/** Demo panel: approve or decline the pretend M-Pesa prompt. Only works when DEMO_MODE is on. */
export class SimulatePayment {
  constructor(private deps: AppDeps) {}

  async execute(input: { actor: Actor; intentId: string; outcome: "approve" | "decline" }): Promise<PaymentIntent> {
    const customerId = requireCustomer(input.actor);
    const { uow, settings, paymentDemo } = this.deps;
    if (!settings.demoMode || !paymentDemo) throw new AppError("FORBIDDEN", "DEMO_ONLY", "The demo panel is only available in demo mode");
    const intent = await uow.run((r) => r.payments.findById(input.intentId));
    if (!intent) throw notFound("Payment");
    if (intent.customerId !== customerId) throw forbidden("This is not your payment");
    if (intent.status === "PENDING" && intent.providerRef) {
      await paymentDemo.resolve(intent.providerRef, input.outcome);
      return settleIntent(this.deps, intent.id, input.outcome === "approve" ? "SUCCEEDED" : "FAILED", "Declined on the phone");
    }
    return intent;
  }
}
