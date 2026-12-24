import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import { createAtprotoAuth, memoryStore } from "@bbthorson/atproto-cf-auth/server";
import { type Context, Hono } from "hono";
import { streamText } from "hono/streaming";
import { buildAntiphonyClient } from "../adapters/antiphony-gateway.js";
import { type Account, type Check, OWNER_SCOPE, type Saved, SpaceTest, STRANGER_SCOPE } from "./checks.js";

/**
 * `npm run dev:space-test`: a page on this machine that tries a player's own
 * private space on a real account (docs/spaces-beta-readiness.md). You sign in
 * on your provider's own page, so nothing here sees a password. Sign-ins are
 * kept in memory and end when it stops.
 */
const port = Number(process.env["PORT"] ?? 8791);
// The IP, not "localhost": AT Protocol only sends local sign-ins back there.
const origin = `http://127.0.0.1:${port}`;

const key = process.env["ANTIPHONY_SERVICE_AUTH_KEY"];
const antiphony = key
  ? buildAntiphonyClient({ baseUrl: "https://api.antiphony.dev", auth: { appDid: "did:web:bardcast.app", serviceAuthKey: key } })
  : undefined;
const test = new SpaceTest({ antiphony });

const auth = createAtprotoAuth({
  appName: "Bardcast space test",
  store: memoryStore(),
  secret: randomBytes(32).toString("hex"),
  basePath: "/atproto",
  redirectTo: "/",
  scope: "atproto",
  // As the app will ask: a provider without spaces refuses, and is asked again without.
  conditionalScopes: [{ scope: OWNER_SCOPE }],
  extraScopes: [STRANGER_SCOPE],
});

let saved: Saved | null = null;
let running = false;

const app = new Hono();

app.use(async (c, next) => {
  if (c.req.header("host") !== `127.0.0.1:${port}`) return c.redirect(origin);
  if (c.req.method === "POST" && c.req.header("origin") !== origin) return c.text("Wrong page", 403);
  await next();
});
app.all("/atproto/*", async (c) => (await auth.handle(c.req.raw)) ?? c.notFound());

const page = readFileSync(new URL("page.html", import.meta.url), "utf8");
app.get("/", (c) => c.html(page));

app.get("/state", async (c) => {
  const user = await auth.getUser(c.req.raw);
  const session = user && (await auth.getOAuthSession(c.req.raw));
  const scope = session ? (await session.getTokenInfo()).scope : "";
  return c.json({
    user: user && { did: user.did, handle: user.handle },
    canUseSpaces: scope.includes("space:"),
    antiphony: Boolean(antiphony),
    saved: saved && { mine: saved.owner === user?.did },
  });
});

app.post("/sign-in", async (c) => {
  const { handle, stranger } = (await c.req.json()) as { handle: string; stranger?: boolean };
  const result = await auth.authorize(c.req.raw, { handle, ...(stranger ? { extraScope: STRANGER_SCOPE } : {}) });
  if (!result.ok) {
    if (result.cause) console.error(result.cause);
    return c.json({ error: `Couldn't start signing in (${result.error}).` }, 400);
  }
  for (const cookie of result.cookies) c.header("set-cookie", cookie, { append: true });
  return c.json({ url: result.url });
});

/** Run some checks, sending each as it finishes, one line of JSON at a time. */
async function run(c: Context, checks: (account: Account, tell: (check: Check) => void) => Promise<void>) {
  const session = await auth.getOAuthSession(c.req.raw);
  if (!session) return c.text("Sign in first", 401);
  if (running) return c.text("A test is already running", 409);
  running = true;
  return streamText(c, async (out) => {
    const lines: Promise<unknown>[] = [];
    try {
      await checks(session, (check) => void lines.push(out.writeln(JSON.stringify(check))));
    } catch (err) {
      console.error(err);
      lines.push(out.writeln(JSON.stringify({ name: "Stopped", ok: false, detail: (err as Error).message } satisfies Check)));
    } finally {
      running = false;
      await Promise.all(lines);
    }
  });
}

app.post("/record", async (c) => {
  if (saved) return c.text("Delete the last recording first", 409);
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  const type = (c.req.header("content-type") ?? "audio/webm").split(";")[0]!;
  return run(c, (account, tell) => test.record(account, { bytes, type }, tell, (s) => (saved = s)));
});

app.post("/stranger", (c) =>
  run(c, async (account, tell) => {
    if (!saved) throw new Error("There's no recording to try to open.");
    await test.stranger(account, saved, tell);
  }),
);

app.post("/delete", (c) =>
  run(c, async (account, tell) => {
    if (!saved) throw new Error("There's nothing to delete.");
    await test.remove(account, saved, tell);
    saved = null;
  }),
);

serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () => {
  console.log(`\n  Open ${origin}\n  Antiphony: ${antiphony ? "will transcribe the recording" : "left out (no ANTIPHONY_SERVICE_AUTH_KEY)"}\n`);
});
