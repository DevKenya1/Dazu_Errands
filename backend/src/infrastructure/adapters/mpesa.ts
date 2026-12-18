import type { PaymentProvider, PaymentRequest, PaymentResult, PaymentStatus } from "../../application/ports/providers";

/**
 * M-Pesa (Safaricom Daraja) payments. STUB: the shape is here so the rest of the app is ready,
 * but nothing calls Daraja yet. Select it with PAYMENT_PROVIDER=mpesa; every call throws.
 *
 * Stage 2 work: OAuth token, STK push (/mpesa/stkpush/v1/processrequest), a callback route that
 * flips PENDING to SUCCEEDED/FAILED, and B2C or reversal APIs for refunds.
 */
export class MpesaPaymentProvider implements PaymentProvider {
  constructor(private readonly config: { consumerKey: string; consumerSecret: string; shortCode: string; passkey: string; callbackUrl: string }) {}

  requestPayment(_req: PaymentRequest): Promise<PaymentResult> {
    return Promise.reject(new Error("MpesaPaymentProvider is not implemented yet"));
  }
  getStatus(_providerRef: string): Promise<PaymentStatus> {
    return Promise.reject(new Error("MpesaPaymentProvider is not implemented yet"));
  }
  refund(_providerRef: string, _amountKes: number): Promise<PaymentResult> {
    return Promise.reject(new Error("MpesaPaymentProvider is not implemented yet"));
  }
}
