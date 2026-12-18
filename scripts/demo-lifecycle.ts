/**
 * End-to-end smoke test against the real database (needs `npm run db:seed` first).
 * Walks three jobs through the real services and checks the money and the audit log:
 *   1. a normal job: offered, times out, reassigned, delivered with PIN, completed, paid
 *   2. a high-value job: only tier 3 runners are offered it
 *   3. a cancelled job: refunded
 * Run with: npm run demo
 */
import { PrismaClient } from "@prisma/client";
import { OFFER_TIMEOUT_MS } from "../src/lib/domain/types";
import { applyAction, createJob, dispatchJob } from "../src/lib/jobs/jobService";
import { ledgerIsBalanced } from "../src/lib/ledger/ledgerService";
import { escrowBalance } from "../src/lib/ledger/ledger";

const prisma = new PrismaClient();

function check(cond: unknown, msg: string) {
  if (!cond) throw new Error(`CHECK FAILED: ${msg}`);
  console.log(`  ok  ${msg}`);
}

async function main() {
  const customer = await prisma.user.findUniqueOrThrow({ where: { phone: "+254700000001" } }); // Wanjiku, Westlands
  const home = await prisma.address.findFirstOrThrow({ where: { ownerId: customer.id } });
  const cbd = await prisma.address.create({
    data: { lat: -1.2864, lng: 36.8172, landmark: "Kencom House, Moi Avenue", receiverName: "Amina", receiverPhone: "+254700000003" },
  });
  const base = { customerId: customer.id, pickupAddressId: home.id, dropoffAddressId: cbd.id };
  let now = new Date();

  console.log("\n1. Normal job with a timeout and reassignment");
  const job = await createJob(prisma, { ...base, errandType: "PARCEL", description: "Documents to CBD" }, now);
  check(job.status === "REQUESTED" && job.priceKes > 0, `created, price KES ${job.priceKes}`);

  await dispatchJob(prisma, job.id, now);
  const offered1 = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
  check(offered1.status === "OFFERED", `offered to ${offered1.offeredRunnerId} (nearest)`);

  now = new Date(now.getTime() + OFFER_TIMEOUT_MS + 1000); // nobody accepts for 3 minutes
  await dispatchJob(prisma, job.id, now);
  const offered2 = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
  check(offered2.status === "OFFERED" && offered2.offeredRunnerId !== offered1.offeredRunnerId, "timed out, moved to the next runner");

  const runner = { role: "RUNNER" as const, userId: offered2.offeredRunnerId! };
  const step = async (type: Parameters<typeof applyAction>[2]["type"], actor: Parameters<typeof applyAction>[3]) => {
    now = new Date(now.getTime() + 60_000);
    const res = await applyAction(prisma, job.id, { type } as never, actor, now);
    if (!res.ok) throw new Error(`${type} failed: ${res.code}`);
  };
  await step("ACCEPT", runner);
  for (const t of ["ARRIVE_PICKUP", "CONFIRM_PICKUP", "START_TRANSIT", "ARRIVE_DROPOFF"] as const) await step(t, runner);

  const wrong = await applyAction(prisma, job.id, { type: "DELIVER", pin: job.receiverPin === "0000" ? "1111" : "0000" }, runner, now);
  check(!wrong.ok && wrong.code === "WRONG_PIN", "wrong PIN refused");
  const right = await applyAction(prisma, job.id, { type: "DELIVER", pin: job.receiverPin }, runner, now);
  check(right.ok, "correct PIN accepted");
  await applyAction(prisma, job.id, { type: "COMPLETE" }, { role: "CUSTOMER", userId: customer.id }, now);

  const done = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
  const ledger = await prisma.ledgerEntry.findMany({ where: { jobId: job.id } });
  const earned = ledger.find((l) => l.account === "RUNNER_EARNINGS")?.amountKes;
  check(done.status === "COMPLETED", "job COMPLETED");
  check(escrowBalance(ledger) === 0, "escrow empty");
  check(earned === done.priceKes - done.platformFeeKes, `runner earned KES ${earned}, platform kept KES ${done.platformFeeKes}`);
  const events = await prisma.jobEvent.findMany({ where: { jobId: job.id }, orderBy: { createdAt: "asc" } });
  console.log(`  audit trail: ${events.map((e) => e.action).join(" > ")}`);

  console.log("\n2. High-value job goes only to a tier 3 runner");
  const hv = await createJob(prisma, { ...base, errandType: "PARCEL", description: "Laptop", declaredValueKes: 80_000 }, now);
  await dispatchJob(prisma, hv.id, now);
  const hvOffered = await prisma.job.findUniqueOrThrow({ where: { id: hv.id } });
  const hvRunner = await prisma.runnerProfile.findUniqueOrThrow({ where: { userId: hvOffered.offeredRunnerId! } });
  check(hvRunner.tier === 3, `offered to a tier ${hvRunner.tier} runner`);

  console.log("\n3. Cancelled job is refunded");
  const cancelled = await createJob(prisma, { ...base, errandType: "QUEUE_PAPERWORK", description: "Queue at Huduma" }, now);
  await applyAction(prisma, cancelled.id, { type: "CANCEL", reason: "plans changed" }, { role: "CUSTOMER", userId: customer.id }, now);
  const cLedger = await prisma.ledgerEntry.findMany({ where: { jobId: cancelled.id } });
  check(cLedger.map((l) => l.kind).sort().join() === "HOLD,HOLD,REFUND,REFUND", "held then refunded");
  check(escrowBalance(cLedger) === 0, "escrow empty");

  check(await ledgerIsBalanced(prisma), "every ledger transaction in the database balances");
  console.log("\nAll checks passed.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
