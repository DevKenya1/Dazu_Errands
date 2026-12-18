import { defineConfig } from "@playwright/test";
import path from "node:path";

// End-to-end test of the happy path in a real (headless) browser, against the real backend and a throwaway
// PostgreSQL database named dazu_e2e. It uses its own ports so it never touches your dev database or dev servers.
// Stop `npm run dev` first (the production build uses the same .next folder).
const root = path.join(__dirname, "..");
const DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/dazu_e2e?schema=public";
const API = "http://localhost:4300";
const WEB = "http://localhost:3300";

export default defineConfig({
  testDir: __dirname,
  testMatch: /.*\.spec\.ts/,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  outputDir: path.join(root, "test-results"),
  globalSetup: path.join(__dirname, "global-setup.ts"),
  use: { baseURL: WEB, trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: [
    {
      command: "npm run start -w backend",
      cwd: root,
      url: `${API}/api/v1/health`,
      timeout: 120_000,
      reuseExistingServer: false,
      env: {
        DATABASE_URL: DB,
        JWT_SECRET: "e2e-secret-e2e-secret-0123456789",
        PORT: "4300",
        FRONTEND_URL: WEB,
        DEMO_MODE: "true",
        DISPATCH_INTERVAL_SECONDS: "2",
        UPLOAD_DIR: path.join(root, "test-results", "uploads"),
      },
    },
    {
      command: "npm run build -w frontend && npm run start -w frontend -- --port 3300",
      cwd: root,
      url: `${WEB}/login`,
      timeout: 360_000,
      reuseExistingServer: false,
      env: { NEXT_PUBLIC_API_URL: API },
    },
  ],
});