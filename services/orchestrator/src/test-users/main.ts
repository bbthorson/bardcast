import { serve } from "@hono/node-server";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { sqliteD1 } from "../adapters/d1/sqlite-d1.js";
import { testWorld } from "./index.js";

/** `npm run dev:test-users`: the whole app on this machine, with people to sign in as. */
if (process.env["NODE_ENV"] === "production") throw new Error("Test users are only for your own machine.");

const port = Number(process.env["PORT"] ?? 8787);
// "localhost" for both: the sign-in cookie is only sent between pages of the same site.
const baseUrl = `http://localhost:${port}`;
const appUrl = "http://localhost:5175";

const { app } = await testWorld({ baseUrl, appUrl, db: sqliteD1() });
serve({ fetch: app.fetch, port, hostname: "localhost" }, () => {
  console.log(`\n  Choose who to be: ${baseUrl}/atproto/as\n  The app: ${appUrl}\n`);
});

// Vite itself, not `npm run dev`, so stopping this stops it too.
const webRoot = new URL("../../../../apps/web/", import.meta.url);
const vite = join(dirname(createRequire(new URL("package.json", webRoot)).resolve("vite/package.json")), "bin/vite.js");
const web = spawn(process.execPath, [vite, "--host", "localhost", "--strictPort"], {
  cwd: webRoot,
  env: { ...process.env, VITE_ORCHESTRATOR_URL: baseUrl },
  stdio: "inherit",
});
web.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    web.kill("SIGTERM");
    process.exit();
  });
}
