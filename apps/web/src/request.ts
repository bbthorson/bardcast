import { ORCHESTRATOR, reportAppFailure } from "@bardcast/app-kit";
import { ErrorResponse } from "@bardcast/domain";
import type { z } from "zod";

/**
 * Every call the app makes to the orchestrator goes through here, so each one
 * is checked against its schema (`@bardcast/domain`'s api.ts) and fails in
 * words a person can read. The linter keeps `fetch` out of the rest of the app.
 */

interface Call {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  /** Sent as JSON. */
  json?: unknown;
  form?: FormData;
  /** Who's asking, for the dev stub sign-in only. With real sign-in the server ignores it. */
  did?: string | undefined;
  /** What to tell the person when the server doesn't say. */
  failed?: string;
}

const FAILED = "That didn't go through. Try again.";
const UNREACHABLE = "We couldn't reach Bardcast. Check your connection and try again.";
const UNREADABLE = "Bardcast sent something this page can't read. Reload the page and try again.";

/** The server said no. `message` is written for people; `code` is its `error`. */
export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "RequestError";
  }
}

async function call(path: string, { method = "GET", json, form, did, failed = FAILED }: Call): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${ORCHESTRATOR}${path}`, {
      method,
      headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...(did ? { "X-Acting-Did": did } : {}) },
      credentials: "include",
      ...(form ? { body: form } : json !== undefined ? { body: JSON.stringify(json) } : {}),
    });
  } catch (err) {
    throw new Error(UNREACHABLE, { cause: err });
  }
  if (res.ok) return res;
  const { data } = ErrorResponse.safeParse(await res.json().catch(() => null));
  // A 500 or 502 is something breaking inside: its message is for whoever runs Bardcast.
  const message = res.status === 500 || res.status === 502 ? undefined : data?.message;
  throw new RequestError(message || failed, res.status, data?.error);
}

/**
 * Check what arrived. An answer that isn't the one asked for (not JSON, or a
 * part of it missing) throws: better than a page that breaks somewhere further
 * on. A mistake deeper down is in one stored record, which may be older than
 * its schema: that's reported and the answer used as it came, because one odd
 * record mustn't lock people out of their whole campaign.
 */
async function read<S extends z.ZodType>(res: Response, path: string, schema: S): Promise<z.output<S>> {
  const body: unknown = await res.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  // Where and what kind only. Never the values: they can be a player's words.
  const where = parsed.error.issues.slice(0, 5).map((i) => `${i.path.map((p) => (typeof p === "number" ? "#" : String(p))).join(".") || "body"} ${i.code}`);
  reportAppFailure("response", `${path.split("?")[0]!.split("/").slice(0, 3).join("/")}: ${[...new Set(where)].join(", ")}`);
  if (parsed.error.issues.every((i) => i.path.length > 1)) return body as z.output<S>;
  throw new Error(UNREADABLE);
}

/** Ask for something and get it back checked. Anything that goes wrong throws an error whose message can be shown. */
export async function request<S extends z.ZodType>(path: string, schema: S, init: Call = {}): Promise<z.output<S>> {
  return read(await call(path, init), path, schema);
}

/** The same, where the server saying it isn't there, or isn't yours to see (403/404), is an answer: null. */
export async function find<S extends z.ZodType>(path: string, schema: S, init: Call = {}): Promise<z.output<S> | null> {
  try {
    return await request(path, schema, init);
  } catch (err) {
    if (err instanceof RequestError && (err.status === 403 || err.status === 404)) return null;
    throw err;
  }
}

/** Tell the server something it has no answer to but "done". */
export async function send(path: string, init: Call): Promise<void> {
  await call(path, init);
}

/** Somewhere the browser itself goes for a file. It takes the sign-in with it. */
export const fileUrl = (path: string) => `${ORCHESTRATOR}${path}`;

/** `/api/campaigns/{id}` and what's under it. */
export const campaignPath = (campaignId: string, rest = "") => `/api/campaigns/${encodeURIComponent(campaignId)}${rest}`;
