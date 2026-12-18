import type {
  Clock,
  EventBus,
  IdGenerator,
  KycProvider,
  PaymentProvider,
  SmsProvider,
  TokenService,
  WhatsAppProvider,
} from "./ports/providers";
import type { UnitOfWork } from "./ports/repositories";

/** Everything a use case may depend on. All interfaces; the composition root supplies the real objects. */
export interface AppDeps {
  uow: UnitOfWork;
  clock: Clock;
  ids: IdGenerator;
  events: EventBus;
  tokens: TokenService;
  payments: PaymentProvider;
  sms: SmsProvider;
  whatsapp: WhatsAppProvider;
  kyc: KycProvider;
}
