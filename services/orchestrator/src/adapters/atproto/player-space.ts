import { parseSpaceRecordUri, parseSpaceUri, spaceOfRecordUri, SpaceTypes, type StrongRef } from "@bardcast/domain";
import { grantsScope } from "@phonicfactory/atproto-cf-auth/spaces";
import { PlayerRepoError } from "../../ports/player-repo.js";
import type { PlayerSpace } from "../../ports/player-space.js";
import { refusalCode, type OAuthSessionLike } from "./put-record.js";
import { AUDIO_POST, CAMPAIGN_PLAYER_SCOPE, PLAYER_SPACE_SCOPE, PRIVATE_PLAYER_SCOPE } from "./scopes.js";

export interface SpaceSession extends OAuthSessionLike {
  getTokenInfo(): Promise<{ scope: string }>;
}

const TIMEOUT_MS = 10_000;
const UPLOAD_TIMEOUT_MS = 30_000;
/** Their PDS saying there's nothing left to delete. */
const GONE = ["RecordNotFound", "RepoNotFound", "SpaceNotFound", "SpaceDeleted"];

/** What they have to have agreed to, for each kind of space. */
const scopeFor = (space: string | undefined): string => {
  if (!space) return PLAYER_SPACE_SCOPE;
  return parseSpaceUri(space)?.type === SpaceTypes.whisper ? PRIVATE_PLAYER_SCOPE : CAMPAIGN_PLAYER_SCOPE;
};

const query = (method: string, params: Record<string, string>) => `/xrpc/${method}?${new URLSearchParams(params)}`;
export const jsonBody = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** The player's space on their own PDS, and what they keep in their campaigns', reached with their sign-in session (docs/spaces-beta-readiness.md). */
export class AtprotoPlayerSpace implements PlayerSpace {
  constructor(private readonly config: { restoreSession: (did: string) => Promise<SpaceSession | null> }) {}

  async save({ did, audio, title, text, space: into, answers }: Parameters<PlayerSpace["save"]>[0]): Promise<StrongRef | null> {
    const session = await this.config.restoreSession(did);
    if (!session || !grantsScope((await session.getTokenInfo()).scope, scopeFor(into), did)) return null;

    const space = into ?? (await this.spaceOf(session, did));
    const record = {
      $type: AUDIO_POST,
      title,
      text: text ?? "",
      ...(audio ? { embed: { $type: "dev.antiphony.embed.audio", audio: await this.upload(session, audio) } } : {}),
      ...(answers ? { reply: { root: answers, parent: answers } } : {}),
      createdAt: new Date().toISOString(),
    };
    const { uri, cid } = await callPds<StrongRef>(session, "/xrpc/com.atproto.space.createRecord", jsonBody({ space, repo: did, collection: AUDIO_POST, record }));
    return { uri, cid };
  }

  private async upload(session: SpaceSession, audio: Blob): Promise<unknown> {
    const { blob } = await callPds<{ blob: unknown }>(session, "/xrpc/com.atproto.repo.uploadBlob", {
      method: "POST",
      // Without its codecs, which the PDS doesn't match against `audio/*`.
      headers: { "content-type": audio.type.split(";")[0] || "audio/webm" },
      body: await audio.arrayBuffer(),
      signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });
    return blob;
  }

  async remove({ did, uri }: { did: string; uri: string }): Promise<void> {
    const at = parseSpaceRecordUri(uri);
    const space = spaceOfRecordUri(uri);
    if (at?.author !== did || !space) throw new Error("not a recording of theirs");
    const { collection, rkey } = at;
    const session = await this.session(did);
    await callPds(session, "/xrpc/com.atproto.space.deleteRecord", jsonBody({ space, repo: did, collection, rkey }), GONE);
  }

  async pass({ did, space }: { did: string; space: string }): Promise<string> {
    const { token } = await callPds<{ token: string }>(await this.session(did), query("com.atproto.space.getDelegationToken", { space }));
    return token;
  }

  private async session(did: string): Promise<SpaceSession> {
    const session = await this.config.restoreSession(did);
    if (!session) throw new PlayerRepoError("unauthorized", "no session to reach their space with");
    return session;
  }

  /**
   * Found by its type, never by a fixed key: a space the player deletes leaves
   * its key unusable, so the next one needs another.
   */
  private async spaceOf(session: SpaceSession, did: string): Promise<string> {
    const spaceType = SpaceTypes.player;
    const { spaces } = await callPds<{ spaces: { space: string }[] }>(session, query("com.atproto.space.listSpaces", { spaceDid: did, spaceType }));
    if (spaces[0]) return spaces[0].space;
    const made = await callPds<{ space: string }>(session, "/xrpc/com.atproto.space.createSpace", jsonBody({ spaceType, policy: { $type: "com.atproto.personalspace.policy" } }));
    return made.space;
  }
}

export async function callPds<T>(session: OAuthSessionLike, path: string, init: RequestInit = {}, fine: string[] = []): Promise<T> {
  let res: Response;
  try {
    res = await session.fetchHandler(path, { signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
  } catch (err) {
    throw new PlayerRepoError("upstream", `couldn't reach the PDS (${err instanceof Error ? err.name : "unknown"})`);
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (res.ok || (body.error && fine.includes(body.error))) return body;
  // The method, never the PDS's message: it can quote what was sent.
  const method = path.slice("/xrpc/".length).split("?")[0];
  throw new PlayerRepoError(refusalCode(res.status, body.error), `${method}: the PDS answered ${res.status} ${body.error ?? ""}`.trim());
}
