/**
 * End-to-end smoke test against the REAL database (Prisma repositories), driven through the real HTTP routes.
 * Needs `npm run db:migrate` and `npm run db:seed` first. Run with: npm run smoke
 *
 * It uses a fake clock, so the 3-minute offer timeout can be tested without waiting.
 */
import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import type { AppDeps } from "../src/application/deps";
import { buildUseCases } from "../src/application/usecases";
import { OFFER_TIMEOUT_MS } from "../src/domain/constants";
import { escrowBalance } from "../src/domain/ledger";
import { MemoryFileStorage } from "../src/infrastructure/adapters/fileStorage";
import { MockKycProvider, MockPaymentProvider, MockSmsProvider, MockWhatsAppProvider } from "../src/infrastructure/adapters/mocks";
import { PrismaUnitOfWork } from "../src/infrastructure/prisma/repositories";
import { CryptoIdGenerator, InMemoryEventBus, JwtTokenService } from "../src/infrastructure/services";
import { buildApp } from "../src/interface/http/app";
import { FakeClock, jobBody } from "../src/testing/testApp";

if (existsSync(".env")) process.loadEnvFile(".env");

const prisma = new PrismaClient();
const clock = new FakeClock(new Date());
const sms = new MockSmsProvider();
const events = new InMemoryEventBus();
const tokens = new JwtTokenService("smoke-test-secret-0123456789");
const deps: AppDeps = {
  settings: { demoMode: false },
  uow: new PrismaUnitOfWork(prisma), clock, ids: new CryptoIdGenerator(), events, tokens,
  payments: new MockPaymentProvider(), sms, whatsapp: new MockWhatsAppProvider(), kyc: new MockKycProvider(), files: new MemoryFileStorage(),
};
const useCases = buildUseCases(deps);

function check(cond: unknown, msg: string) {
  if (!cond) throw new Error(`CHECK FAILED: ${msg}`);
  console.log(`  ok  ${msg}`);
}

async function main() {
  const app = await buildApp({
    useCases, tokens, events,
    checkDatabase: () => prisma.$queryRaw`SELECT 1`.then(() => "up" as const, () => "down" as const),
  });
  const call = async (method: "GET" | "POST" | "PUT", url: string, token?: string, payload?: object) => {
    const res = await app.inject({ method, url: `/api/v1${url}`, headers: token ? { authorization: `Bearer ${token}` } : undefined, payload });
    return { status: res.statusCode, body: res.json() };
  };
  const login = async (phone: string) => {
    await call("POST", "/auth/otp/request", undefined, { phone });
    const code = /(\d{6})/.exec(sms.sent.filter((m) => m.to === phone).at(-1)!.message)![1];
    const r = await call("POST", "/auth/otp/verify", undefined, { phone, code });
    if (r.status !== 200) throw new Error(`login ${phone}: ${JSON.stringify(r.body)}`);
    return r.body.token as string;
  };
  const tokenFor = async (userId: string) => login((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).phone);

  // Seeded runners start offline and locations expire after 10 minutes, so put them online with a fresh position.
  await prisma.runnerProfile.updateMany({ where: { tier: { gte: 1 } }, data: { isOnline: true, lastLocationAt: new Date() } });

  console.log("\nHealth");
  const health = await call("GET", "/health");
  check(health.body.database === "up", "database reachable through the API");

  console.log("\n1. Full delivery with a timeout and reassignment (real Postgres)");
  const customer = await login("+254700000001"); // seeded: Wanjiku, Westlands
  const created = await call("POST", "/jobs", customer, jobBody());
  check(created.status === 201 && created.body.status === "OFFERED", `job ${created.body.id} offered, KES ${created.body.priceKes}`);
  const job = created.body;

  clock.advance(OFFER_TIMEOUT_MS + 1000); // nobody accepts for 3 minutes
  await useCases.dispatchPendingJobs.execute();
  const moved = (await call("GET", `/jobs/${job.id}`, customer)).body;
  check(moved.status === "OFFERED" && moved.offeredRunnerId !== job.offeredRunnerId, "offer timed out and moved to the next nearest runner");

  const runner = await tokenFor(moved.offeredRunnerId);
  check((await call("POST", `/jobs/${job.id}/accept`, runner)).status === 200, "runner accepted");
  for (const action of ["ARRIVE_PICKUP", "CONFIRM_PICKUP", "START_TRANSIT", "ARRIVE_DROPOFF"]) {
    check((await call("POST", `/jobs/${job.id}/advance`, runner, { action })).status === 200, action);
  }
  const wrong = job.receiverPin === "0000" ? "1111" : "0000";
  check((await call("POST", `/jobs/${job.id}/deliver`, runner, { pin: wrong })).body.error?.code === "WRONG_PIN", "wrong PIN refused");
  check((await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).pinAttempts === 1, "wrong attempt was saved");
  check((await call("POST", `/jobs/${job.id}/deliver`, runner, { pin: job.receiverPin })).body.status === "DELIVERED", "correct PIN accepted");
  check((await call("POST", `/jobs/${job.id}/complete`, customer)).body.status === "COMPLETED", "customer confirmed, COMPLETED");

  const entries = await prisma.ledgerEntry.findMany({ where: { jobId: job.id } });
  check(escrowBalance(entries) === 0, "escrow empty");
  const row = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
  check(entries.find((e) => e.account === "RUNNER_EARNINGS")?.amountKes === row.priceKes - row.platformFeeKes, "runner paid price minus platform fee");
  const audit = await prisma.jobEvent.findMany({ where: { jobId: job.id }, orderBy: { createdAt: "asc" } });
  console.log(`  audit: ${audit.map((e) => e.action).join(" > ")}`);

  console.log("\n2. High-value job goes only to a tier 3 runner");
  const hv = await call("POST", "/jobs", customer, jobBody({ declaredValueKes: 80_000 }));
  const hvRunner = await prisma.runnerProfile.findUniqueOrThrow({ where: { userId: hv.body.offeredRunnerId } });
  check(hvRunner.tier === 3, `offered to a tier ${hvRunner.tier} runner`);

  console.log("\n3. Cancelled job is refunded");
  const c = await call("POST", "/jobs", customer, jobBody());
  check((await call("POST", `/jobs/${c.body.id}/cancel`, customer)).body.status === "CANCELLED", "cancelled");
  const cEntries = await prisma.ledgerEntry.findMany({ where: { jobId: c.body.id } });
  check(cEntries.some((e) => e.kind === "REFUND") && escrowBalance(cEntries) === 0, "held then refunded");

  console.log("\n4. Ledger totals across the whole database");
  const rows = await prisma.ledgerEntry.groupBy({ by: ["transactionId", "direction"], _sum: { amountKes: true } });
  const net = new Map<string, number>();
  for (const r of rows) net.set(r.transactionId, (net.get(r.transactionId) ?? 0) + (r.direction === "DEBIT" ? 1 : -1) * (r._sum.amountKes ?? 0));
  check([...net.values()].every((v) => v === 0), `all ${net.size} ledger transactions balance`);

  await app.close();
  console.log("\nAll smoke checks passed.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    // leave no phantom online runners behind for human testers
    await prisma.runnerProfile.updateMany({ data: { isOnline: false } }).catch(() => undefined);
    await prisma.$disconnect();
  });
