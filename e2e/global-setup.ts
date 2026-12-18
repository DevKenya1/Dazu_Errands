import { execSync } from "node:child_process";
import path from "node:path";

/** Creates/updates the throwaway e2e database and fills it with the seeded demo accounts. */
export default async function globalSetup() {
  const env = {
    ...process.env,
    DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/dazu_e2e?schema=public",
  };
  const cwd = path.join(__dirname, "..", "backend");
  execSync("npx prisma migrate deploy", { cwd, env, stdio: "inherit" });
  execSync("npx tsx scripts/reset-demo.ts", { cwd, env, stdio: "inherit" });
}