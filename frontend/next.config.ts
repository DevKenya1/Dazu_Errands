import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @dazu/shared is plain TypeScript source; Next compiles it with the app.
  transpilePackages: ["@dazu/shared"],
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
