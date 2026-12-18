import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // each API test boots a full Fastify app (routes, Swagger, validation); allow for slow or busy machines
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: { JWT_SECRET: "test-secret-test-secret-123456" },
  },
});