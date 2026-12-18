// Writes the OpenAPI document to docs/openapi.json. Run: npm run openapi
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createTestApp } from "../src/testing/testApp";

async function main() {
  const { app } = await createTestApp(); // in-memory wiring is enough: we only need the route definitions
  await app.ready();
  const out = join(__dirname, "..", "..", "docs", "openapi.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(app.swagger(), null, 2) + "\n");
  console.log(`Wrote ${out}`);
  await app.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
