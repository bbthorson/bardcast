import type { StrongRef } from "@bardcast/domain";

/** Minimal subset of `@atproto/oauth-client`'s `OAuthSession` needed for XRPC writes. */
export interface OAuthSessionLike {
  fetchHandler(pathname: string, init?: RequestInit): Promise<Response>;
}

/** Their PDS refused a write. `message` is the PDS's own, when it gave one. */
export class PutRecordError extends Error {
  constructor(
    readonly code: "unauthorized" | "scope_missing" | "upstream",
    readonly status: number,
    /** The PDS's name for what went wrong ("InvalidRequest"). */
    readonly error: string | undefined,
    message: string | undefined,
  ) {
    super(message ?? error ?? `PDS putRecord failed (${status})`);
    this.name = "PutRecordError";
  }
}

const TIMEOUT_MS = 10_000;

/** `com.atproto.repo.putRecord`, as the player. */
export async function putRecord(
  session: OAuthSessionLike,
  input: { repo: string; collection: string; rkey: string; record: Record<string, unknown> },
): Promise<StrongRef> {
  const res = await session.fetchHandler("/xrpc/com.atproto.repo.putRecord", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.ok) return (await res.json()) as StrongRef;
  const { error, message } = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  throw new PutRecordError(refusalCode(res.status, error), res.status, error, message);
}

/** Whether the player has to sign in again (the first two), or it may work by itself later. */
export function refusalCode(status: number, error: string | undefined): PutRecordError["code"] {
  if (status === 401) return "unauthorized";
  return status === 403 || error === "InvalidScope" || error === "InsufficientScope" ? "scope_missing" : "upstream";
}
