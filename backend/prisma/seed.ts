import { PrismaClient } from "@prisma/client";
import { seedDatabase } from "../src/infrastructure/prisma/seedData";

// `npm run db:seed`. The data itself lives in src/infrastructure/prisma/seedData.ts so the admin
// "reset demo data" button can use it too.
const prisma = new PrismaClient();

seedDatabase(prisma)
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());