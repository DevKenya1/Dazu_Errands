import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../application/deps";
import type { Clock } from "../application/ports/providers";
import { buildUseCases, type UseCases } from "../application/usecases";
import { MemoryFileStorage } from "../infrastructure/adapters/fileStorage";
import { MockKycProvider, MockPaymentProvider, MockSmsProvider, MockWhatsAppProvider } from "../infrastructure/adapters/mocks";
import { InMemoryUnitOfWork, emptyState } from "../infrastructure/memory/inMemory";
import { CryptoIdGenerator, InMemoryEventBus, JwtTokenService } from "../infrastructure/services";
import { buildApp } from "../interface/http/app";

export class FakeClock implements Clock {
  constructor(private t = new Date("2026-03-01T09:00:00Z")) {}
  now() {
    return new Date(this.t);
  }
  advance(ms: number) {
    this.t = new Date(this.t.getTime() + ms);
  }
}

/** Westlands pickup, CBD drop-off: the default errand used in tests. */
export const WESTLANDS = { lat: -1.2676, lng: 36.8108 };
export const CBD = { lat: -1.2864, lng: 36.8172 };

export interface TestApp {
  app: FastifyInstance;
  uow: InMemoryUnitOfWork;
  clock: FakeClock;
  sms: MockSmsProvider;
  payments: MockPaymentProvider;
  files: MemoryFileStorage;
  events: InMemoryEventBus;
  useCases: UseCases;
  deps: AppDeps;
  /** Sign in through the real OTP endpoints (reads the code from the mock SMS). Creates the account if new. */
  login(phone: string, role?: "CUSTOMER" | "RUNNER", name?: string): Promise<{ token: string; userId: string }>;
  /** Insert a user straight into the store, e.g. an admin (who can't self-register). */
  insertUser(user: { id: string; role: "CUSTOMER" | "RUNNER" | "ADMIN"; name: string; phone: string }): Promise<void>;
  /** A verified runner at a location. Returns their auth token. */
  addRunner(phone: string, opts: { tier: number; lat: number; lng: number; online?: boolean }): Promise<{ token: string; userId: string }>;
  auth(token: string): { authorization: string };
}

/** The whole API wired to in-memory storage and mock providers: fast, no database, same use cases. */
export async function createTestApp(options: { demoMode?: boolean; manualPayments?: boolean } = {}): Promise<TestApp> {
  const uow = new InMemoryUnitOfWork();
  const clock = new FakeClock();
  const sms = new MockSmsProvider();
  const payments = new MockPaymentProvider(options.manualPayments ? "manual" : "auto");
  const events = new InMemoryEventBus();
  const tokens = new JwtTokenService("test-secret-test-secret-123456");
  const deps: AppDeps = {
    settings: { demoMode: options.demoMode ?? false },
    uow, clock, ids: new CryptoIdGenerator(), events, tokens, payments, sms,
    whatsapp: new MockWhatsAppProvider(), kyc: new MockKycProvider(),
    files: new MemoryFileStorage(), paymentDemo: payments,
    demoData: options.demoMode ? { reset: async () => void Object.assign(uow.state, emptyState()) } : undefined,
  };
  const useCases = buildUseCases(deps);
  const app = await buildApp({ useCases, tokens, events, demoMode: options.demoMode });

  const t: TestApp = {
    app, uow, clock, sms, payments, events, useCases, deps, files: deps.files as MemoryFileStorage,
    auth: (token) => ({ authorization: `Bearer ${token}` }),

    async login(phone, role = "CUSTOMER", name = "Test User") {
      await app.inject({ method: "POST", url: "/api/v1/auth/otp/request", payload: { phone } });
      const code = /\b(\d{6})\b/.exec(sms.sent.filter((m) => m.to === phone).at(-1)!.message)![1];
      const res = await app.inject({ method: "POST", url: "/api/v1/auth/otp/verify", payload: { phone, code, role, name } });
      if (res.statusCode !== 200) throw new Error(`login failed: ${res.body}`);
      const body = res.json();
      return { token: body.token, userId: body.user.id };
    },

    async insertUser(user) {
      await uow.run((r) => r.users.create(user));
    },

    async addRunner(phone, { tier, lat, lng, online = true }) {
      const session = await t.login(phone, "RUNNER", "Runner " + phone.slice(-4));
      await uow.run(async (r) => {
        await r.runners.setLocation(session.userId, lat, lng, clock.now());
        await r.runners.setOnline(session.userId, online);
        // Tier is set by verification in real life; tests set it directly.
        uow.state.profiles.set(session.userId, { ...uow.state.profiles.get(session.userId)!, tier });
      });
      return session;
    },
  };
  return t;
}

export const jobBody = (over: Record<string, unknown> = {}) => ({
  errandType: "PARCEL",
  description: "Documents for a client",
  pickup: { ...WESTLANDS, landmark: "Opposite Sarit Centre", receiverPhone: "0711000111" },
  dropoff: { ...CBD, landmark: "Kencom House, Moi Avenue", receiverName: "Amina", receiverPhone: "0722000222" },
  declaredValueKes: 0,
  ...over,
});
