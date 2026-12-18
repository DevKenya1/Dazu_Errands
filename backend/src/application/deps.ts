import type {
  Clock,
  EventBus,
  DemoData,
  FileStorage,
  IdGenerator,
  KycProvider,
  PaymentDemoControl,
  PaymentProvider,
  SmsProvider,
  TokenService,
  WhatsAppProvider,
} from "./ports/providers";
import type { UnitOfWork } from "./ports/repositories";

/** Everything a use case may depend on. All interfaces; the composition root supplies the real objects. */
export interface AppSettings {
  /** DEMO_MODE: OTP codes are returned in the API response and demo tools are enabled. Never use with real users. */
  demoMode: boolean;
}

export interface AppDeps {
  settings: AppSettings;
  uow: UnitOfWork;
  clock: Clock;
  ids: IdGenerator;
  events: EventBus;
  tokens: TokenService;
  payments: PaymentProvider;
  sms: SmsProvider;
  whatsapp: WhatsAppProvider;
  kyc: KycProvider;
  files: FileStorage;
  /** Present only with the mock payment provider; used by the demo panel when DEMO_MODE is on. */
  paymentDemo?: PaymentDemoControl;
  /** Present only when DEMO_MODE is on. */
  demoData?: DemoData;
}
