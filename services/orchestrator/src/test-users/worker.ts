import type { D1Database } from "../adapters/d1/d1.js";
import { objectD1, type ObjectState } from "../adapters/d1/object-d1.js";
import { testWorld, type TestWorld } from "./index.js";
import { PASS_PAGE, passCookie, passPage, passMatches, hasPass } from "../password-gate.js";

/**
 * The test copy: the whole app with the test users in it, on the internet for
 * trying on a phone or with friends (docs/test-users.md). It's a Worker of its
 * own (`wrangler.test-copy.jsonc`), with none of the real one's data, storage
 * or keys. Anyone let in can be any test user, so everything is behind a
 * password, and without one set it lets nobody in.
 */
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  WORLD: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
  /** Set with `wrangler secret put TEST_PASSWORD`. */
  TEST_PASSWORD?: string;
  /** Where this is, for the links it makes. */
  PUBLIC_URL: string;
}

/** Browsers ask for these without cookies, and they say nothing. */
const OPEN = new Set(["/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"]);
const FOR_THE_WORLD = /^\/(api|atproto|xrpc|test-users)\/|^\/healthz$/;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!env.TEST_PASSWORD) return new Response("This test copy has no password yet, so it's closed.", { status: 503 });
    if (OPEN.has(url.pathname)) return env.ASSETS.fetch(request);

    if (url.pathname === PASS_PAGE && request.method === "POST") {
      const form = await request.formData().catch(() => null);
      const next = String(form?.get("next") ?? "/");
      if (!(await passMatches(String(form?.get("password") ?? ""), env.TEST_PASSWORD))) return passPage(next, "That's not it. Try again.");
      return new Response(null, { status: 303, headers: { location: /^\/(?![/\\])/.test(next) ? next : "/", "set-cookie": await passCookie(env.TEST_PASSWORD) } });
    }
    if (!(await hasPass(request, env.TEST_PASSWORD))) {
      if (request.method === "GET" && request.headers.get("accept")?.includes("text/html")) return passPage(url.pathname === PASS_PAGE ? "/" : url.pathname + url.search);
      return Response.json({ error: "unauthorized", message: "The test copy needs its password." }, { status: 401 });
    }
    return FOR_THE_WORLD.test(url.pathname) ? env.WORLD.get(env.WORLD.idFromName("world")).fetch(request) : env.ASSETS.fetch(request);
  },
};

/** One object holds everything, so everybody trying it is in the same world. */
export class TestCopy {
  private readonly db: D1Database;
  private world: Promise<TestWorld> | undefined;

  constructor(
    state: ObjectState,
    private readonly env: Env,
  ) {
    this.db = objectD1(state.storage);
  }

  async fetch(request: Request): Promise<Response> {
    this.world ??= testWorld({ baseUrl: this.env.PUBLIC_URL, appUrl: this.env.PUBLIC_URL, db: this.db }).catch((err: unknown) => {
      this.world = undefined; // try again on the next request
      throw err;
    });
    return (await this.world).app.fetch(request);
  }
}
