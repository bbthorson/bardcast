import { createAntiphonyClient } from "@antiphony/client";
import { d1Store } from "@bbthorson/atproto-cf-auth/server";
import { objectD1, type ObjectState } from "../adapters/d1/object-d1.js";
import { hasPass, PASS_PAGE, passCookie, passMatches, passPage } from "../password-gate.js";
import { spaceTestApp } from "./app.js";
import page from "./page.html";

/**
 * The space test online, for running it from a phone (docs/spaces-beta-readiness.md).
 * A Worker of its own (`wrangler.space-test.jsonc`) with none of the real one's
 * data or keys, behind a password. The real one signs its calls to Antiphony
 * (`signer.ts`). Meant to be deleted once the test is done.
 */
interface Env {
  TEST: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
  /** `SpaceTestSigner` on the live Worker. */
  SIGNER: { fetch(url: string, init: RequestInit): Promise<Response> };
  /** Until both are set, nobody gets in. */
  TEST_PASSWORD?: string;
  SESSION_SECRET?: string;
  /** Where this is. */
  PUBLIC_URL: string;
}

const ABOUT = "This tries out private spaces on a real account. Use a spare one.";

/** A sign-in provider reads who's asking from here, without a cookie. */
const CLIENT_METADATA = "/atproto/client-metadata.json";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!env.TEST_PASSWORD || !env.SESSION_SECRET) return new Response("This has no password yet, so it's closed.", { status: 503 });

    if (url.pathname === PASS_PAGE && request.method === "POST") {
      const form = await request.formData().catch(() => null);
      if (!(await passMatches(String(form?.get("password") ?? ""), env.TEST_PASSWORD))) return passPage("/", "That's not it. Try again.", ABOUT);
      return new Response(null, { status: 303, headers: { location: "/", "set-cookie": await passCookie(env.TEST_PASSWORD) } });
    }
    if (url.pathname !== CLIENT_METADATA && !(await hasPass(request, env.TEST_PASSWORD))) return passPage("/", "", ABOUT);
    return env.TEST.get(env.TEST.idFromName("test")).fetch(request);
  },
};

/** One object, so a sign-in and its recording are remembered from one page to the next. */
export class SpaceTestObject {
  private readonly app: ReturnType<typeof spaceTestApp>;

  constructor(state: ObjectState, env: Env) {
    const antiphony = createAntiphonyClient({
      baseUrl: "https://api.antiphony.dev",
      signServiceAuth: async ({ lxm }) => {
        const res = await env.SIGNER.fetch("https://signer.internal/", { method: "POST", body: JSON.stringify({ lxm }) });
        if (!res.ok) throw new Error(`The live Worker wouldn't sign ${lxm}: ${await res.text()}`);
        return res.text();
      },
    });
    this.app = spaceTestApp({ origin: env.PUBLIC_URL, store: d1Store(objectD1(state.storage)), secret: env.SESSION_SECRET!, page, antiphony });
  }

  async fetch(request: Request): Promise<Response> {
    return this.app.fetch(request);
  }
}
