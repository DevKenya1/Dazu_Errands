import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @dazu/shared is plain TypeScript source; Next compiles it with the app.
  transpilePackages: ["@dazu/shared"],
  // Docker builds set NEXT_OUTPUT=standalone: a small self-contained server in .next/standalone.
  // (Left off for local builds: the standalone copy step can fail on Windows without symlink rights.)
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const, outputFileTracingRoot: path.join(__dirname, "..") } : {}),
  // Tailwind v4 is wired through its Turbopack loader (this is how the project was scaffolded).
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  async headers() {
    return [
      {
        // The service worker must never be served from a stale HTTP cache.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
