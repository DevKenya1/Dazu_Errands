// Production build: bundles our code (and the shared package) into backend/dist/main.js and dist/seed.js.
// npm packages stay external and are installed in the runtime image with `npm ci --omit=dev`.
import { build } from "esbuild";

const keepPackagesExternal = {
  name: "keep-packages-external",
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (args) => {
      if (args.kind === "entry-point") return undefined;
      if (args.path === "@dazu/shared" || args.path.startsWith("@dazu/shared/")) return undefined; // TypeScript source: bundle it
      return { path: args.path, external: true };
    });
  },
};

await build({
  entryPoints: { main: "src/main.ts", seed: "prisma/seed.ts" },
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  sourcemap: true,
  plugins: [keepPackagesExternal],
  logLevel: "info",
});