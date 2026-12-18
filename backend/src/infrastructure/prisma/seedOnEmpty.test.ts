import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../config";
import { seedIfEmpty } from "./seedOnEmpty";

/** A fake "database" with a user counter that the fake seed fills, like the real one. */
function fakeDb(initialUsers: number) {
  const state = { users: initialUsers };
  const seed = vi.fn(async () => {
    state.users += 14; // 1 admin + 5 customers + 8 runners
  });
  return { state, seed, db: { user: { count: async () => state.users } } };
}
const logger = () => {
  const lines: string[] = [];
  return { lines, log: { info: (m: string) => void lines.push(m) } };
};

describe("seedIfEmpty (SEED_ON_EMPTY)", () => {
  it("seeds an empty database once and says so", async () => {
    const { db, seed, state } = fakeDb(0);
    const { lines, log } = logger();
    expect(await seedIfEmpty(db, seed, log)).toBe("seeded");
    expect(seed).toHaveBeenCalledTimes(1);
    expect(state.users).toBe(14);
    expect(lines.join("\n")).toMatch(/empty, seeding/);
    expect(lines.join("\n")).toMatch(/now has 14 user/);
  });

  it("never touches a database that already has users, however few", async () => {
    for (const existing of [1, 3, 500]) {
      const { db, seed, state } = fakeDb(existing);
      const { lines, log } = logger();
      expect(await seedIfEmpty(db, seed, log)).toBe("skipped");
      expect(seed).not.toHaveBeenCalled();
      expect(state.users).toBe(existing); // nothing added, nothing overwritten
      expect(lines.join("\n")).toContain(`already has ${existing} user(s)`);
    }
  });

  it("is safe to run on every restart: it seeds the first time and skips every time after", async () => {
    const { db, seed } = fakeDb(0);
    const { log } = logger();
    expect(await seedIfEmpty(db, seed, log)).toBe("seeded");
    expect(await seedIfEmpty(db, seed, log)).toBe("skipped");
    expect(await seedIfEmpty(db, seed, log)).toBe("skipped");
    expect(seed).toHaveBeenCalledTimes(1);
  });

  it("does not hide failures: if the check or the seed fails, startup sees the error", async () => {
    const { log } = logger();
    const seed = vi.fn();
    await expect(seedIfEmpty({ user: { count: async () => Promise.reject(new Error("db down")) } }, seed, log)).rejects.toThrow("db down");
    expect(seed).not.toHaveBeenCalled(); // when it cannot tell, it must not seed
    await expect(seedIfEmpty({ user: { count: async () => 0 } }, async () => Promise.reject(new Error("seed broke")), log)).rejects.toThrow("seed broke");
  });
});

describe("SEED_ON_EMPTY setting", () => {
  const base = { DATABASE_URL: "x", JWT_SECRET: "0123456789abcdef" } as NodeJS.ProcessEnv;
  it("is off unless asked for", () => {
    expect(loadConfig(base).SEED_ON_EMPTY).toBe(false);
    expect(loadConfig({ ...base, SEED_ON_EMPTY: "true" }).SEED_ON_EMPTY).toBe(true);
    expect(loadConfig({ ...base, SEED_ON_EMPTY: "false" }).SEED_ON_EMPTY).toBe(false);
  });
});