// Starts the production website. Used by the repo-root `npm start` (what hosts like MKON run after `npm run build -w frontend`).
//
//  - Listens on the PORT environment variable (default 3000) and binds to 0.0.0.0, so it is reachable from outside a container.
//  - Works with both kinds of build:
//      normal build       -> `next start`
//      standalone build   -> (NEXT_OUTPUT=standalone, as in the Docker images) the self-contained server. Plain
//                            `next start` refuses to serve that output, so we run its server.js instead.
import { spawn } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const frontend = join(dirname(fileURLToPath(import.meta.url)), "..");
const port = process.env.PORT || "3000";
const host = "0.0.0.0";
const standaloneServer = join(frontend, ".next", "standalone", "frontend", "server.js");

let command;
let args;
const env = { ...process.env, PORT: port, HOSTNAME: host, NODE_ENV: "production" };

if (existsSync(standaloneServer)) {
  // A standalone build leaves the static files and public/ folder outside its bundle. Put them where its server looks.
  const bundle = join(frontend, ".next", "standalone", "frontend");
  if (!existsSync(join(bundle, ".next", "static"))) cpSync(join(frontend, ".next", "static"), join(bundle, ".next", "static"), { recursive: true });
  if (!existsSync(join(bundle, "public")) && existsSync(join(frontend, "public"))) cpSync(join(frontend, "public"), join(bundle, "public"), { recursive: true });
  console.log(`Starting the standalone website server on ${host}:${port}`);
  command = process.execPath;
  args = [standaloneServer];
} else {
  if (!existsSync(join(frontend, ".next", "BUILD_ID"))) {
    console.error('No production build found. Run "npm run build -w frontend" first.');
    process.exit(1);
  }
  const nextBin = createRequire(join(frontend, "package.json")).resolve("next/dist/bin/next");
  console.log(`Starting next start on ${host}:${port}`);
  command = process.execPath;
  args = [nextBin, "start", "-H", host, "-p", port];
}

const child = spawn(command, args, { cwd: frontend, env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal)); // pass shutdown on to the server
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));