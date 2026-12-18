import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import type { AppDeps } from "./application/deps";
import { buildUseCases } from "./application/usecases";
import { LocalDiskFileStorage } from "./infrastructure/adapters/fileStorage";
import { MockKycProvider, MockPaymentProvider, MockSmsProvider, MockWhatsAppProvider } from "./infrastructure/adapters/mocks";
import { DarajaPaymentProvider } from "./infrastructure/adapters/daraja";
import { MpesaPaymentProvider } from "./infrastructure/adapters/mpesa";
import { loadConfig } from "./infrastructure/config";
import { startDispatchWorker } from "./infrastructure/dispatchWorker";
import { PrismaDemoData } from "./infrastructure/prisma/demoData";
import { seedDatabase } from "./infrastructure/prisma/seedData";
import { seedIfEmpty } from "./infrastructure/prisma/seedOnEmpty";
import { PrismaUnitOfWork } from "./infrastructure/prisma/repositories";
import { CryptoIdGenerator, InMemoryEventBus, JwtTokenService, SystemClock } from "./infrastructure/services";
import { buildApp } from "./interface/http/app";

/**
 * Composition root: the only file that knows about every layer.
 * It picks the concrete classes (Prisma, mock providers, JWT) and hands them to the use cases.
 */
async function main() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const config = loadConfig();
  if (config.DEMO_MODE) {
    const bar = "!".repeat(78);
    console.warn(`\n${bar}\n!! DEMO_MODE IS ON: login codes are returned by the API and shown on screen,\n!! and the admin "reset demo data" button works. Never use this with real users.\n${bar}\n`);
  }

  const prisma = new PrismaClient();

  if (config.SEED_ON_EMPTY) {
    if (!config.DEMO_MODE) {
      console.warn("SEED_ON_EMPTY is on while DEMO_MODE is off: the seeded accounts (including an admin with a known phone number) can only be logged into through real SMS codes, which this prototype does not send.");
    }
    await seedIfEmpty(prisma, () => seedDatabase(prisma, () => undefined), { info: (m) => console.log(m) });
  }
  const events = new InMemoryEventBus();
  const tokens = new JwtTokenService(config.JWT_SECRET);

  const payments =
    config.PAYMENT_PROVIDER === "daraja"
      ? new DarajaPaymentProvider({
          env: config.DARAJA_ENV,
          consumerKey: config.DARAJA_CONSUMER_KEY!,
          consumerSecret: config.DARAJA_CONSUMER_SECRET!,
          shortCode: config.DARAJA_SHORT_CODE!,
          passkey: config.DARAJA_PASSKEY!,
          callbackUrl: config.DARAJA_CALLBACK_URL!,
        })
      : config.PAYMENT_PROVIDER === "mpesa"
      ? new MpesaPaymentProvider({
          consumerKey: config.MPESA_CONSUMER_KEY ?? "",
          consumerSecret: config.MPESA_CONSUMER_SECRET ?? "",
          shortCode: config.MPESA_SHORT_CODE ?? "",
          passkey: config.MPESA_PASSKEY ?? "",
          callbackUrl: config.MPESA_CALLBACK_URL ?? "",
        })
      : new MockPaymentProvider(config.DEMO_MODE ? "manual" : "auto"); // demo: wait for the demo panel to approve

  const deps: AppDeps = {
    settings: { demoMode: config.DEMO_MODE },
    uow: new PrismaUnitOfWork(prisma),
    clock: new SystemClock(),
    ids: new CryptoIdGenerator(),
    events,
    tokens,
    payments,
    sms: new MockSmsProvider(true), // prints login codes to this console
    whatsapp: new MockWhatsAppProvider(),
    kyc: new MockKycProvider(),
    files: new LocalDiskFileStorage(config.UPLOAD_DIR),
    paymentDemo: payments instanceof MockPaymentProvider ? payments : undefined,
    demoData: config.DEMO_MODE ? new PrismaDemoData(prisma) : undefined,
  };
  const useCases = buildUseCases(deps);

  const app = await buildApp({
    useCases,
    tokens,
    events,
    corsOrigins: config.FRONTEND_URL.split(",").map((s) => s.trim()),
    demoMode: config.DEMO_MODE,
    logger: config.NODE_ENV !== "test",
    checkDatabase: () =>
      prisma.$queryRaw`SELECT 1`.then(
        () => "up" as const,
        () => "down" as const,
      ),
  });

  // Background worker: expires job offers after 3 minutes and moves the job to the next nearest runner.
  const stopWorker = startDispatchWorker(async () => (await useCases.dispatchPendingJobs.execute()) + (await useCases.retryFailedRefunds.execute()), config.DISPATCH_INTERVAL_SECONDS, {
    info: (m) => app.log.info(m),
    error: (e, m) => app.log.error(e, m),
  });

  const shutdown = async () => {
    stopWorker();
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await app.listen({ port: config.PORT, host: config.HOST });
  console.log(`Dazu API ready: http://localhost:${config.PORT}/api/v1/health  (docs: /api/v1/docs)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
