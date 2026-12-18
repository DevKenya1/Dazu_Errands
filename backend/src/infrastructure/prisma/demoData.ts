import type { PrismaClient } from "@prisma/client";
import type { DemoData } from "../../application/ports/providers";
import { seedDatabase, wipeDatabase } from "./seedData";

/** Wipes the database and re-seeds the demo accounts. Uploaded files on disk are left alone. */
export class PrismaDemoData implements DemoData {
  constructor(private prisma: PrismaClient) {}
  async reset() {
    await wipeDatabase(this.prisma);
    await seedDatabase(this.prisma, () => undefined);
  }
}