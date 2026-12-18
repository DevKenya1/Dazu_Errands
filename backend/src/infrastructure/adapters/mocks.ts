import type {
  KycProvider,
  KycResult,
  PaymentDemoControl,
  PaymentProvider,
  PaymentRequest,
  PaymentResult,
  PaymentStatus,
  SmsProvider,
  WhatsAppProvider,
} from "../../application/ports/providers";

// In-memory mock providers: used in development and tests. They never call the outside world.

let counter = 0;
const nextId = (prefix: string) => `${prefix}_${++counter}`;

/**
 * Pretend M-Pesa. In "auto" mode every payment succeeds at once. In "manual" mode (used with DEMO_MODE) payments
 * wait as PENDING, like a real STK push, until the demo panel approves or declines them via resolve().
 */
export class MockPaymentProvider implements PaymentProvider, PaymentDemoControl {
  readonly payments = new Map<string, PaymentResult & PaymentRequest>();
  /** Set to make the next payment fail. */
  failNext = false;
  /** Set to make refunds throw (to test the retry worker). */
  failRefunds = false;

  constructor(private readonly mode: "auto" | "manual" = "auto") {}

  async resolve(providerRef: string, outcome: "approve" | "decline") {
    const p = this.payments.get(providerRef);
    if (!p) throw new Error(`Unknown payment ${providerRef}`);
    if (p.status === "PENDING") p.status = outcome === "approve" ? "SUCCEEDED" : "FAILED";
  }

  async requestPayment(req: PaymentRequest): Promise<PaymentResult> {
    const result: PaymentResult = {
      providerRef: nextId("pay"),
      status: this.failNext ? "FAILED" : this.mode === "manual" ? "PENDING" : "SUCCEEDED",
    };
    this.failNext = false;
    this.payments.set(result.providerRef, { ...req, ...result });
    return result;
  }

  async getStatus(providerRef: string): Promise<PaymentStatus> {
    // After a server restart the mock forgets payments; treat those as expired rather than crashing.
    return this.payments.get(providerRef)?.status ?? "FAILED";
  }

  async refund(providerRef: string, amountKes: number): Promise<PaymentResult> {
    if (this.failRefunds) throw new Error("Mock provider: refund failed");
    const p = this.payments.get(providerRef);
    if (!p) return { providerRef, status: "REFUNDED" }; // forgotten after a restart: the ledger is the record
    if (p.status !== "SUCCEEDED") throw new Error(`Payment ${providerRef} cannot be refunded`);
    if (amountKes > p.amountKes) throw new Error("Refund exceeds payment");
    p.status = "REFUNDED";
    return { providerRef, status: "REFUNDED" };
  }
}

/** Records messages and prints them to the console, so you can read login codes while developing. */
export class MockSmsProvider implements SmsProvider {
  readonly sent: { id: string; to: string; message: string }[] = [];
  constructor(private readonly print = false) {}

  async send(to: string, message: string) {
    const msg = { id: nextId("sms"), to, message };
    this.sent.push(msg);
    if (this.print) console.log(`[MockSMS] to ${to}: ${message}`);
    return { id: msg.id };
  }
}

export class MockWhatsAppProvider implements WhatsAppProvider {
  readonly sent: { id: string; to: string; text?: string; template?: string; params?: Record<string, string> }[] = [];
  async sendText(to: string, text: string) {
    const msg = { id: nextId("wa"), to, text };
    this.sent.push(msg);
    return { id: msg.id };
  }
  async sendTemplate(to: string, template: string, params: Record<string, string>) {
    const msg = { id: nextId("wa"), to, template, params };
    this.sent.push(msg);
    return { id: msg.id };
  }
}

/** Passes everything unless the input contains "FAIL" (handy for testing rejection paths). */
export class MockKycProvider implements KycProvider {
  private check(...inputs: string[]): KycResult {
    return inputs.some((i) => i.includes("FAIL")) ? { passed: false, reason: "Mock rejection" } : { passed: true };
  }
  async verifyNationalId(idNumber: string, fullName: string) {
    return this.check(idNumber, fullName);
  }
  async matchSelfieToId(selfieRef: string, idPhotoRef: string) {
    return this.check(selfieRef, idPhotoRef);
  }
  async checkPoliceClearance(certificateNumber: string) {
    return this.check(certificateNumber);
  }
}
