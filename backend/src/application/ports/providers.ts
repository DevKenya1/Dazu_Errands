// Provider interfaces for outside services. Infrastructure implements them (mock now, real later).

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

/** Lets a demo panel approve or decline a pending payment. Only the mock provider has one. */
export interface PaymentDemoControl {
  resolve(providerRef: string, outcome: "approve" | "decline"): Promise<void>;
}

/** Wipes all data and re-creates the demo accounts. Only wired up (and only callable) in DEMO_MODE. */
export interface DemoData {
  reset(): Promise<void>;
}

// ---------- File storage ----------

export interface FileStorage {
  /** Stores the bytes and returns a path to read them back with. */
  save(bytes: Buffer, extension: string): Promise<string>;
  read(path: string): Promise<Buffer>;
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

// ---------- Small utilities ----------

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  newId(): string;
  /** Random numeric string of the given length, e.g. an OTP or a delivery PIN. */
  newDigits(length: number): string;
}

export interface TokenClaims {
  userId: string;
  role: "CUSTOMER" | "RUNNER" | "ADMIN";
}

export interface TokenService {
  sign(claims: TokenClaims): string;
  /** Returns the claims, or null if the token is invalid or expired. */
  verify(token: string): TokenClaims | null;
}

/** Fan-out of realtime events (job status, runner location). Delivered to SSE clients. */
export interface EventBus {
  publish(topic: string, event: unknown): void;
  subscribe(topic: string, handler: (event: unknown) => void): () => void;
}

export const jobTopic = (jobId: string) => `job:${jobId}`;
