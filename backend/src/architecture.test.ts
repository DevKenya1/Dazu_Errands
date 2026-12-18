import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Enforces the dependency rule from docs/architecture.md: source dependencies point inwards only.
 *
 *   domain  <-  application  <-  infrastructure
 *                    ^                ^
 *                    +--- interface   +--- main.ts (composition root, may import everything)
 *
 * This test reads the import statements of every source file and fails if a layer reaches outwards.
 */
const SRC = join(__dirname);

type Layer = "domain" | "application" | "infrastructure" | "interface";
const ALLOWED: Record<Layer, Layer[]> = {
  domain: [],
  application: ["domain"],
  infrastructure: ["domain", "application"],
  interface: ["domain", "application"], // never infrastructure: it receives implementations through use cases
};

/** Packages each layer may import. Everything else (fastify, prisma, jsonwebtoken, ...) is banned inside the core. */
const EXTERNAL_ALLOWED: Record<Layer, (spec: string) => boolean> = {
  domain: (s) => s === "@dazu/shared" || s === "node:crypto",
  application: (s) => s === "@dazu/shared" || s === "node:crypto",
  infrastructure: () => true,
  interface: (s) => s === "@dazu/shared" || s === "zod" || s === "fastify" || s.startsWith("@fastify/") || s === "fastify-type-provider-zod",
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

function importsOf(file: string): string[] {
  const text = readFileSync(file, "utf8");
  return [...text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]);
}

const sources = files(SRC).filter(
  (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !relative(SRC, f).startsWith("testing" + sep) && relative(SRC, f) !== "main.ts",
);

const layerOf = (file: string): Layer => relative(SRC, file).split(sep)[0] as Layer;

describe("architecture: dependencies point inwards", () => {
  it("finds the source files for all four layers", () => {
    const layers = new Set(sources.map(layerOf));
    expect([...layers].sort()).toEqual(["application", "domain", "infrastructure", "interface"]);
  });

  for (const layer of Object.keys(ALLOWED) as Layer[]) {
    it(`${layer} only imports from allowed layers and packages`, () => {
      const violations: string[] = [];
      for (const file of sources.filter((f) => layerOf(f) === layer)) {
        for (const spec of importsOf(file)) {
          const rel = relative(SRC, file);
          if (spec.startsWith(".")) {
            const target = relative(SRC, join(file, "..", spec)).split(sep)[0];
            const targetLayer = target as Layer;
            if (targetLayer !== layer && !ALLOWED[layer].includes(targetLayer)) violations.push(`${rel} -> ${spec}`);
          } else if (!EXTERNAL_ALLOWED[layer](spec)) {
            violations.push(`${rel} -> ${spec} (package not allowed in ${layer})`);
          }
        }
      }
      expect(violations).toEqual([]);
    });
  }

  it("the frontend never imports Prisma or the backend", () => {
    const frontend = join(SRC, "..", "..", "frontend", "src");
    const bad = files(frontend)
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .flatMap((f) => importsOf(f).filter((s) => /prisma|@dazu\/backend|backend\//.test(s)).map((s) => `${relative(frontend, f)} -> ${s}`));
    expect(bad).toEqual([]);
  });
});
