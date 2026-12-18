// Adapter interfaces for outside services, plus in-memory mocks. No real implementations yet.
// Real providers (e.g. M-Pesa Daraja, Africa's Talking, WhatsApp Cloud API, a KYC vendor)
// would implement these same interfaces, so the rest of the app never changes.

// ---------- Payments ----------

export type PaymentStatus = "PENDING" | "SUCCEEDED" | "FAILED" | "REFUNDED";

export interface PaymentRequest {
  phone: string; // +254...
  amountKes: number;
  reference: string; // our job id
}

export interface PaymentResult {
  providerRef: string;
  status: PaymentStatus;
}

export interface PaymentProvider {
  /** Ask the customer to pay (e.g. M-Pesa STK push). */
  requestPayment(req: PaymentRequest): Promise<PaymentResult>;
  getStatus(providerRef: string): Promise<PaymentStatus>;
  refund(providerRef: string, amountKes: number): Promise<PaymentResult>;
}

// ---------- Messaging ----------

export interface SmsProvider {
  send(to: string, message: string): Promise<{ id: string }>;
}

export interface WhatsAppProvider {
  sendText(to: string, text: string): Promise<{ id: string }>;
  sendTemplate(to: string, template: string, params: Record<string, string>): Promise<{ id: string }>;
}

// ---------- KYC ----------

export interface KycResult {
  passed: boolean;
  reason?: string;
}

export interface KycProvider {
  verifyNationalId(idNumber: string, fullName: string): Promise<KycResult>;
  matchSelfieToId(selfieRef: string, idPhotoRef: string): Promise<KycResult>;
  checkPoliceClearance(certificateNumber: string): Promise<KycResult>;
}

// ---------- Mocks ----------

let counter = 0;
const nextId = (prefix: string) => `${prefix}_${++counter}`;

export class MockPaymentProvider implements PaymentProvider {
  readonly payments = new Map<string, PaymentResult & PaymentRequest>();
  /** Set to make the next payment fail. */
  failNext = false;

  async requestPayment(req: PaymentRequest): Promise<PaymentResult> {
    const result: PaymentResult = {
      providerRef: nextId("pay"),
      status: this.failNext ? "FAILED" : "SUCCEEDED",
    };
    this.failNext = false;
    this.payments.set(result.providerRef, { ...req, ...result });
    return result;
  }

  async getStatus(providerRef: string): Promise<PaymentStatus> {
    const p = this.payments.get(providerRef);
    if (!p) throw new Error(`Unknown payment ${providerRef}`);
    return p.status;
  }

  async refund(providerRef: string, amountKes: number): Promise<PaymentResult> {
    const p = this.payments.get(providerRef);
    if (!p || p.status !== "SUCCEEDED") throw new Error(`Payment ${providerRef} cannot be refunded`);
    if (amountKes > p.amountKes) throw new Error("Refund exceeds payment");
    p.status = "REFUNDED";
    return { providerRef, status: "REFUNDED" };
  }
}

export class MockSmsProvider implements SmsProvider {
  readonly sent: { id: string; to: string; message: string }[] = [];
  async send(to: string, message: string) {
    const msg = { id: nextId("sms"), to, message };
    this.sent.push(msg);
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

export interface Providers {
  payments: PaymentProvider;
  sms: SmsProvider;
  whatsapp: WhatsAppProvider;
  kyc: KycProvider;
}

export function createMockProviders(): Providers {
  return {
    payments: new MockPaymentProvider(),
    sms: new MockSmsProvider(),
    whatsapp: new MockWhatsAppProvider(),
    kyc: new MockKycProvider(),
  };
}
