/**
 * Wipes the database named in DATABASE_URL and re-seeds the demo accounts. DESTRUCTIVE: used by the end-to-end test
 * on its own throwaway database. Run: npm run db:reseed -w backend   (with DATABASE_URL set)
 */
import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { seedDatabase, wipeDatabase } from "../src/infrastructure/prisma/seedData";

if (existsSync(".env")) process.loadEnvFile(".env"); // does not override variables that are already set

const prisma = new PrismaClient();
console.log(`Resetting ${process.env.DATABASE_URL?.replace(/:\/\/[^@]*@/, "://***@")}`);
wipeDatabase(prisma)
  .then(() => seedDatabase(prisma, () => undefined))
  .then(() => console.log("Database wiped and re-seeded."))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());