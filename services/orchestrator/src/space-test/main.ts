import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { memoryStore } from "@phonicfactory/atproto-cf-auth/server";
import { buildAntiphonyClient } from "../adapters/antiphony-gateway.js";
import { spaceTestApp } from "./app.js";

/** `npm run dev:space-test`: the space test on this machine. Sign-ins are kept in memory and end when it stops. */
const port = Number(process.env["PORT"] ?? 8791);
// The IP, not "localhost": AT Protocol only sends local sign-ins back there.
const origin = `http://127.0.0.1:${port}`;

const key = process.env["ANTIPHONY_SERVICE_AUTH_KEY"];
const antiphony = key
  ? buildAntiphonyClient({ baseUrl: "https://api.antiphony.dev", auth: { appDid: "did:web:bardcast.app", serviceAuthKey: key } })
  : undefined;

const app = spaceTestApp({
  origin,
  antiphony,
  store: memoryStore(),
  secret: randomBytes(32).toString("hex"),
  page: readFileSync(new URL("page.html", import.meta.url), "utf8"),
});

serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () => {
  console.log(`\n  Open ${origin}\n  Antiphony: ${antiphony ? "will transcribe the recording" : "left out (no ANTIPHONY_SERVICE_AUTH_KEY)"}\n`);
});
