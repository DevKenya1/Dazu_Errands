import { PrismaClient, type VerificationType } from "@prisma/client";
import { quoteErrand } from "../src/domain/pricing";

/**
 * Seed data for development. Safe to run repeatedly: people, zones and addresses are matched
 * by phone/name, and runner verifications are rebuilt each time.
 *
 * All phone numbers are fake test numbers.
 */
const prisma = new PrismaClient();

// Approximate centres of each zone.
const ZONES = [
  { name: "Westlands", lat: -1.2676, lng: 36.8108, radiusKm: 3 },
  { name: "Kilimani", lat: -1.2921, lng: 36.7872, radiusKm: 3 },
  { name: "CBD", lat: -1.2864, lng: 36.8172, radiusKm: 2 },
  { name: "Upper Hill", lat: -1.2993, lng: 36.8134, radiusKm: 2 },
  { name: "Lang'ata", lat: -1.3500, lng: 36.7500, radiusKm: 5 },
] as const;

const ALL: VerificationType[] = ["ID_CHECK", "SELFIE", "GUARANTOR", "POLICE_CLEARANCE"];
const TIER_VERIFICATIONS: Record<number, VerificationType[]> = {
  0: [],
  1: ALL.slice(0, 2),
  2: ALL.slice(0, 3),
  3: ALL,
};

const CUSTOMERS = [
  { name: "Wanjiku Kamau", phone: "+254700000001", zone: "Westlands", landmark: "Opposite Sarit Centre, green gate" },
  { name: "Brian Otieno", phone: "+254700000002", zone: "Kilimani", landmark: "Yaya Centre, 2nd floor reception" },
  { name: "Amina Hassan", phone: "+254700000003", zone: "CBD", landmark: "Next to Kencom House, Moi Avenue" },
  { name: "Peter Mwangi", phone: "+254700000004", zone: "Upper Hill", landmark: "Behind Nairobi Hospital, Argwings Kodhek Rd" },
  { name: "Grace Achieng", phone: "+254700000005", zone: "Lang'ata", landmark: "Near Wilson Airport gate, Lang'ata Rd" },
];

// Eight runners: tiers 0 to 3, spread over the zones. All start OFFLINE: a tester logs in as a runner and goes online,\n// so no phantom runner catches a job nobody is operating. Dispatch also ignores locations older than 10 minutes.
const RUNNERS = [
  { name: "Kevin Njoroge", phone: "+254711000001", tier: 3, zone: "Westlands", online: false, dLat: 0.002, dLng: 0.001 },
  { name: "Mercy Wambui", phone: "+254711000002", tier: 2, zone: "Westlands", online: false, dLat: -0.004, dLng: 0.003 },
  { name: "Samuel Kiprop", phone: "+254711000003", tier: 3, zone: "Kilimani", online: false, dLat: 0.001, dLng: -0.002 },
  { name: "Faith Muthoni", phone: "+254711000004", tier: 1, zone: "CBD", online: false, dLat: 0.003, dLng: 0.002 },
  { name: "Hassan Abdi", phone: "+254711000005", tier: 2, zone: "CBD", online: false, dLat: -0.002, dLng: -0.001 },
  { name: "Joyce Akinyi", phone: "+254711000006", tier: 3, zone: "Upper Hill", online: false, dLat: 0.0, dLng: 0.004 },
  { name: "Dennis Maina", phone: "+254711000007", tier: 1, zone: "Lang'ata", online: false, dLat: 0.005, dLng: -0.003 },
  { name: "Lucy Chebet", phone: "+254711000008", tier: 0, zone: "Kilimani", online: false, dLat: -0.003, dLng: 0.002 }, // new, unverified, offline
] as const;

async function main() {
  const zones = new Map<string, { id: string; lat: number; lng: number }>();
  for (const z of ZONES) {
    const row = await prisma.zone.upsert({
      where: { name: z.name },
      update: { centerLat: z.lat, centerLng: z.lng, radiusKm: z.radiusKm },
      create: { name: z.name, centerLat: z.lat, centerLng: z.lng, radiusKm: z.radiusKm },
    });
    zones.set(z.name, { id: row.id, lat: z.lat, lng: z.lng });
  }

  const admin = await prisma.user.upsert({
    where: { phone: "+254722000000" },
    update: {},
    create: { role: "ADMIN", name: "Dazu Admin", phone: "+254722000000", email: "admin@dazu.test" },
  });

  const customers = [];
  for (const c of CUSTOMERS) {
    const z = zones.get(c.zone)!;
    const user = await prisma.user.upsert({
      where: { phone: c.phone },
      update: {},
      create: { role: "CUSTOMER", name: c.name, phone: c.phone },
    });
    if ((await prisma.address.count({ where: { ownerId: user.id } })) === 0) {
      await prisma.address.create({
        data: {
          ownerId: user.id, label: "Home", lat: z.lat, lng: z.lng, landmark: c.landmark,
          receiverName: c.name, receiverPhone: c.phone,
        },
      });
    }
    customers.push(user);
  }

  const now = new Date();
  for (const r of RUNNERS) {
    const z = zones.get(r.zone)!;
    const user = await prisma.user.upsert({
      where: { phone: r.phone },
      update: {},
      create: { role: "RUNNER", name: r.name, phone: r.phone },
    });
    const location = { lastLat: z.lat + r.dLat, lastLng: z.lng + r.dLng, lastLocationAt: now };
    await prisma.runnerProfile.upsert({
      where: { userId: user.id },
      update: { tier: r.tier, isOnline: r.online, homeZoneId: z.id, ...location },
      create: { userId: user.id, tier: r.tier, isOnline: r.online, homeZoneId: z.id, ...location },
    });
    // Rebuild verification records so the tier always matches them.
    await prisma.verification.deleteMany({ where: { runnerId: user.id } });
    const approved = TIER_VERIFICATIONS[r.tier];
    const pending = r.tier === 0 ? (["ID_CHECK", "SELFIE"] as const) : [];
    await prisma.verification.createMany({
      data: [
        ...approved.map((type) => ({
          runnerId: user.id, type, status: "APPROVED" as const, reviewedById: admin.id, reviewedAt: now,
          documentRef: `seed/${type.toLowerCase()}/${r.phone}`,
        })),
        ...pending.map((type) => ({ runnerId: user.id, type, status: "PENDING" as const })),
      ],
    });
  }

  // A favourite runner and a household circle, so those tables have an example.
  const [wanjiku, brian] = customers;
  const kevin = await prisma.user.findUniqueOrThrow({ where: { phone: "+254711000001" } });
  await prisma.favouriteRunner.upsert({
    where: { customerId_runnerId: { customerId: wanjiku.id, runnerId: kevin.id } },
    update: {},
    create: { customerId: wanjiku.id, runnerId: kevin.id },
  });
  if ((await prisma.householdCircle.count({ where: { ownerId: wanjiku.id } })) === 0) {
    await prisma.householdCircle.create({
      data: {
        name: "Kamau family", ownerId: wanjiku.id,
        members: { create: [{ userId: wanjiku.id, relation: "self" }, { userId: brian.id, relation: "brother" }] },
      },
    });
  }

  console.log(`Seeded ${ZONES.length} zones, 1 admin, ${CUSTOMERS.length} customers, ${RUNNERS.length} runners.`);
  console.log("\nSample price quotes (Westlands -> each zone, KES):");
  const w = zones.get("Westlands")!;
  for (const z of ZONES) {
    const row = [(["PARCEL", "BUY_AND_DELIVER", "QUEUE_PAPERWORK", "PICKUP_POINT"] as const)
      .map((t) => `${t}=${quoteErrand(t, w, zones.get(z.name)!).priceKes}`)];
    console.log(`  ${z.name.padEnd(11)} ${row.join(" ")}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
