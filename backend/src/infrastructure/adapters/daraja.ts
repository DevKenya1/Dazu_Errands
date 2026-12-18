import type { PaymentProvider, PaymentRequest, PaymentResult, PaymentStatus } from "../../application/ports/providers";

export interface DarajaConfig {
  consumerKey: string;
  consumerSecret: string;
  /** Paybill / till number. The Daraja sandbox shortcode is 174379. */
  shortCode: string;
  passkey: string;
  /** Daraja insists on a public HTTPS callback URL, even though we poll for the result instead of using it. */
  callbackUrl: string;
  env: "sandbox" | "production";
}

type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/**
 * M-Pesa via Safaricom Daraja (STK push). SKELETON for the SANDBOX: select with PAYMENT_PROVIDER=daraja.
 * The mock stays the default. Credentials come from environment variables only and are never stored in the repo.
 *
 * What works: OAuth token, STK push (customer gets the PIN prompt), and status checks via the STK query API
 * (the app polls GET /payments/:id, which ends up in getStatus below).
 * What does not: refunds. Daraja refunds need the Reversal API with an initiator name and an encrypted security
 * credential. refund() throws, so a failed refund stays flagged and is retried (see RetryFailedRefunds).
 * Not production-ready: no retry or timeout policy, no callback route, and amounts must be whole KES.
 */
export class DarajaPaymentProvider implements PaymentProvider {
  private token: { value: string; expiresAt: number } | null = null;
  private readonly base: string;

  constructor(
    private readonly config: DarajaConfig,
    private readonly http: FetchLike = fetch as unknown as FetchLike,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.base = config.env === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 30_000) return this.token.value;
    const basic = Buffer.from(`${this.config.consumerKey}:${this.config.consumerSecret}`).toString("base64");
    const res = await this.http(`${this.base}/oauth/v1/generate?grant_type=client_credentials`, { headers: { Authorization: `Basic ${basic}` } });
    const body = (await res.json()) as { access_token?: string; expires_in?: string };
    if (!res.ok || !body.access_token) throw new Error(`Daraja authentication failed (HTTP ${res.status})`);
    this.token = { value: body.access_token, expiresAt: Date.now() + Number(body.expires_in ?? 3000) * 1000 };
    return this.token.value;
  }

  /** Daraja timestamps are YYYYMMDDHHmmss; the password is base64(shortcode + passkey + timestamp). */
  private stamp() {
    const d = this.now();
    const p = (n: number) => String(n).padStart(2, "0");
    const timestamp = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
    return { timestamp, password: Buffer.from(`${this.config.shortCode}${this.config.passkey}${timestamp}`).toString("base64") };
  }

  private async post(path: string, body: unknown) {
    const res = await this.http(`${this.base}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await this.accessToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { ok: res.ok, status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, string> };
  }

  async requestPayment(req: PaymentRequest): Promise<PaymentResult> {
    const { timestamp, password } = this.stamp();
    const phone = req.phone.replace(/^\+/, ""); // Daraja wants 2547XXXXXXXX
    const res = await this.post("/mpesa/stkpush/v1/processrequest", {
      BusinessShortCode: this.config.shortCode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: "CustomerPayBillOnline",
      Amount: req.amountKes,
      PartyA: phone,
      PartyB: this.config.shortCode,
      PhoneNumber: phone,
      CallBackURL: this.config.callbackUrl,
      AccountReference: req.reference.slice(0, 12),
      TransactionDesc: "Dazu errand",
    });
    if (!res.ok || res.body.ResponseCode !== "0" || !res.body.CheckoutRequestID) {
      return { providerRef: res.body.CheckoutRequestID ?? "none", status: "FAILED" };
    }
    return { providerRef: res.body.CheckoutRequestID, status: "PENDING" }; // the customer now approves on their phone
  }

  async getStatus(providerRef: string): Promise<PaymentStatus> {
    const { timestamp, password } = this.stamp();
    const res = await this.post("/mpesa/stkpushquery/v1/query", {
      BusinessShortCode: this.config.shortCode,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: providerRef,
    });
    if (res.body.ResultCode === undefined) return "PENDING"; // Daraja answers with an error while the prompt is still open
    return res.body.ResultCode === "0" ? "SUCCEEDED" : "FAILED"; // 1032 = cancelled by the customer, 1 = insufficient funds, ...
  }

  refund(_providerRef: string, _amountKes: number): Promise<PaymentResult> {
    return Promise.reject(new Error("Daraja refunds are not implemented yet (needs the Reversal API and an initiator credential)"));
  }
}