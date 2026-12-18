/**
 * SEED_ON_EMPTY: seeds the demo accounts at startup, but ONLY when the database has no users at all.
 * It never touches a database that already has users, so redeploys and restarts can never overwrite real or test data.
 */
export interface UserCounter {
  user: { count(): Promise<number> };
}

export type SeedOnEmptyResult = "seeded" | "skipped";

export async function seedIfEmpty(
  db: UserCounter,
  seed: () => Promise<void>,
  log: { info: (msg: string) => void },
): Promise<SeedOnEmptyResult> {
  const users = await db.user.count();
  if (users > 0) {
    log.info(`SEED_ON_EMPTY: the database already has ${users} user(s), so nothing was seeded and nothing was changed`);
    return "skipped";
  }
  log.info("SEED_ON_EMPTY: the users table is empty, seeding the demo accounts...");
  await seed();
  log.info(`SEED_ON_EMPTY: done, the database now has ${await db.user.count()} user(s) (admin, customers, runners)`);
  return "seeded";
}