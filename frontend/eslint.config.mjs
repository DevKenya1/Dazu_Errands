import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The frontend is a pure API client. It must never touch the database or the backend's code.
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@prisma/*", "prisma", "pg"], message: "The frontend must never import Prisma or touch the database. Call the API instead." },
            { group: ["@dazu/backend", "@dazu/backend/*", "**/backend/**"], message: "The frontend may only share code through @dazu/shared." },
          ],
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "public/sw.js"]),
]);

export default eslintConfig;
