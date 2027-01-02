import {
  AntiphonyClientError,
  createAntiphonyClient,
  type AntiphonyClient,
} from "@phonicfactory/antiphony-client";
import {
  createServiceAuthSigner,
  importPrivateKeyJwk,
  importPrivateKeyPkcs8,
  type ServiceAuthSigner,
} from "@phonicfactory/antiphony-client/service-auth";
import { EMBED_NSID } from "@phonicfactory/antiphony-shared";
import { parseSpaceRecordUri, parseSpaceUri, rkeyOfRecordUri, spaceOfRecordUri, SpaceTypes, type AtUri, type SpaceKey } from "@bardcast/domain";
import {
  AntiphonyError,
  type AntiphonyGateway,
  type AntiphonyPrompt,
  type AntiphonyReply,
  type SpaceAuthor,
} from "../ports/antiphony-gateway.js";
import type { SpaceRecording, SpaceRecordings } from "../ports/player-space.js";

/** postId (rkey) is the last segment of a post's record URI. */
export function postIdFromUri(uri: string): string {
  return rkeyOfRecordUri(uri);
}

/**
 * The DID in a space post URI's author segment, or null for a flat or malformed
 * URI.
 */
export function authorSegmentOfUri(uri: string): string | null {
  const author = parseSpaceRecordUri(uri)?.author;
  return author?.startsWith("did:") ? author : null;
}

function sameSpace(
  a: { type: string; skey: string } | null | undefined,
  b: { type: string; skey: string } | null | undefined,
): boolean {
  return a?.type === b?.type && a?.skey === b?.skey;
}

/**
 * A post created with `spaceAuthor: "actor"` must carry the acting player's DID
 * in its author segment. An Antiphony older than 0.10.1 ignores the field and
 * seals Bardcast's DID there instead: refuse that loudly rather than keep it.
 */
function assertAuthorSegment(uri: string, spaceAuthor: SpaceAuthor | undefined, actingDid: string): void {
  if (spaceAuthor !== "actor" || authorSegmentOfUri(uri) === actingDid) return;
  throw new AntiphonyError(
    `${uri} doesn't carry ${actingDid} as its author segment: Antiphony must be 0.10.1 or later`,
    502,
    "SPACE_AUTHOR_IGNORED",
  );
}

function toAntiphonyError(err: unknown): never {
  if (err instanceof AntiphonyError) throw err;
  if (err instanceof AntiphonyClientError) {
    throw new AntiphonyError(err.message, err.status, err.code);
  }
  throw err;
}

function isUnregisteredTenantError(err: unknown): boolean {
  return (
    err instanceof AntiphonyClientError &&
    err.status === 403 &&
    err.message.includes("dev.antiphony.tenant.register")
  );
}

export interface AntiphonyServiceAuthConfig {
  /** Bardcast's app DID (`iss`, e.g. `did:web:bardcast.app`). */
  appDid?: `did:${string}` | undefined;
  /** ES256 P-256 private key (PKCS#8 PEM or JSON JWK string) matching `#kid` in `appDid`'s DID doc. */
  serviceAuthKey?: string | undefined;
  /** Key fragment in `appDid`'s DID doc (defaults to `"atproto"`). */
  serviceAuthKid?: string | undefined;
  /** Target Antiphony service DID (`aud`, defaults to `"did:web:api.antiphony.dev"`). */
  antiphonyServiceDid?: string | undefined;
}

type JwkInput = Parameters<typeof importPrivateKeyJwk>[0];

function isoDate(value: string | Date | undefined): string {
  if (value instanceof Date) return value.toISOString();
  return value ?? new Date().toISOString();
}

/** Mints short-lived ES256 AT Protocol service-auth JWTs from Bardcast to one service, each bound to one XRPC method (`lxm`). */
export function buildServiceAuthSigner(config: { appDid: `did:${string}`; key: string; kid?: string | undefined; aud: string }): ServiceAuthSigner {
  const rawKey = config.key.trim();
  let signer: Promise<ServiceAuthSigner> | undefined;
  const load = async (): Promise<ServiceAuthSigner> =>
    createServiceAuthSigner({
      iss: config.appDid,
      aud: config.aud,
      kid: config.kid ?? "atproto",
      privateKey: rawKey.startsWith("{") ? await importPrivateKeyJwk(JSON.parse(rawKey) as JwkInput) : await importPrivateKeyPkcs8(rawKey),
    });
  return async (operation) => (await (signer ??= load()))(operation);
}

/** The signer for `@phonicfactory/antiphony-client`, when `serviceAuthKey` and `appDid` are configured. */
export function buildAntiphonyServiceAuthSigner(config: AntiphonyServiceAuthConfig): ServiceAuthSigner | undefined {
  if (!config.serviceAuthKey || !config.appDid) return undefined;
  return buildServiceAuthSigner({
    appDid: config.appDid,
    key: config.serviceAuthKey,
    kid: config.serviceAuthKid,
    aud: config.antiphonyServiceDid ?? "did:web:api.antiphony.dev",
  });
}

export function buildAntiphonyClient(config: {
  baseUrl: string;
  auth: AntiphonyServiceAuthConfig;
  fetch?: typeof fetch;
}): AntiphonyClient {
  const signServiceAuth = buildAntiphonyServiceAuthSigner(config.auth);
  return createAntiphonyClient({
    baseUrl: config.baseUrl,
    ...(signServiceAuth ? { signServiceAuth } : {}),
    ...(config.fetch ? { fetch: config.fetch } : {}),
  });
}

/**
 * Default AntiphonyGateway adapter: wraps the published `@phonicfactory/antiphony-client`
 * XRPC client with AT Protocol ES256 service-auth and Bardcast's space/author
 * placement guards.
 */
export class ClientAntiphonyGateway implements AntiphonyGateway, SpaceRecordings {
  /** Spaces already put by this instance; the PUT is idempotent, so this only saves round trips. */
  private readonly ensured = new Set<string>();
  private registering: Promise<void> | undefined;

  constructor(
    private readonly client: AntiphonyClient,
    private readonly displayName = "Bardcast",
  ) {}

  private async registerTenantOnce(): Promise<void> {
    if (!this.registering) {
      this.registering = this.client
        .registerTenant({ displayName: this.displayName })
        .then(() => undefined)
        .finally(() => {
          this.registering = undefined;
        });
    }
    await this.registering;
  }

  private async withTenantRegistration<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (!isUnregisteredTenantError(err)) throw err;
      await this.registerTenantOnce();
      return await fn();
    }
  }

  async ensureSpace(space: SpaceKey): Promise<void> {
    const id = `${space.type}/${space.skey}`;
    if (this.ensured.has(id)) return;
    try {
      // Bardcast is the managing app of every space it makes: it decides who
      // hears what, and hands out the signed links accordingly.
      await this.withTenantRegistration(() =>
        this.client.putSpace({
          type: space.type,
          skey: space.skey,
          readPolicy: "managing-app",
          writePolicy: "managing-app",
        }),
      );
      this.ensured.add(id);
    } catch (err) {
      toAntiphonyError(err);
    }
  }

  private async uploadToSpace(audio: Blob, actingDid: string, space: SpaceKey) {
    const bytes = new Uint8Array(await audio.arrayBuffer());
    const contentType = audio.type || "audio/webm";
    const idempotencyKey = crypto.randomUUID();
    const result = await this.withTenantRegistration(() =>
      this.client.uploadAudio(
        {
          bytes,
          contentType,
          spaceType: space.type,
          skey: space.skey,
        },
        {
          actor: actingDid,
          actorDid: actingDid,
          idempotencyKey,
        },
      ),
    );
    if (!sameSpace(result.space, space)) {
      throw new AntiphonyError(
        `audio is stored ${result.space ? `in ${result.space.type}/${result.space.skey}` : "publicly"}, not in ${space.type}/${space.skey}: the same recording was uploaded elsewhere first`,
        409,
        "AUDIO_PLACEMENT",
      );
    }
    return result.blob;
  }

  async createPrompt(input: {
    title: string;
    scene?: string;
    audio?: Blob;
    actingDid: `did:${string}`;
    space: SpaceKey;
    spaceAuthor: SpaceAuthor;
  }): Promise<AntiphonyPrompt> {
    await this.ensureSpace(input.space);
    try {
      const audioBlob = input.audio
        ? await this.uploadToSpace(input.audio, input.actingDid, input.space)
        : undefined;

      const idempotencyKey = crypto.randomUUID();
      const created = await this.withTenantRegistration(() =>
        this.client.createPost(
          {
            text: input.scene ?? "",
            title: input.title,
            ...(audioBlob ? { embed: { $type: EMBED_NSID.Audio, audio: audioBlob } } : {}),
            space: input.space,
            spaceAuthor: input.spaceAuthor,
          },
          {
            actor: input.actingDid,
            actorDid: input.actingDid,
            idempotencyKey,
          },
        ),
      );

      assertAuthorSegment(created.uri, input.spaceAuthor, input.actingDid);
      const postId = postIdFromUri(created.uri);

      // Hydrate when audio is attached so callers can read the fresh signed playback URL if needed.
      const view = audioBlob
        ? await this.withTenantRegistration(() => this.client.getPost(postId))
        : undefined;
      return {
        uri: created.uri,
        cid: created.cid,
        postId,
        title: view?.record.title ?? input.title,
        ...(view?.embed?.url ? { audioUrl: view.embed.url } : {}),
        createdAt: isoDate(view?.record.createdAt),
      };
    } catch (err) {
      toAntiphonyError(err);
    }
  }

  async listReplies(promptUri: AtUri): Promise<AntiphonyReply[]> {
    const postId = postIdFromUri(promptUri);
    const out: AntiphonyReply[] = [];
    let cursor: string | undefined;
    try {
      for (let guard = 0; guard < 50; guard++) {
        const page = await this.withTenantRegistration(() =>
          this.client.getThread({ id: postId, ...(cursor ? { cursor } : {}) }),
        );
        for (const item of page.replies) {
          out.push({
            uri: item.uri,
            cid: item.cid,
            promptUri,
            author: item.authorId,
            ...(item.authorDid ? { authorDid: item.authorDid } : {}),
            ...(item.embed?.url ? { audioUrl: item.embed.url } : {}),
            ...(item.embed?.transcript?.text ? { transcript: item.embed.transcript.text } : {}),
            ...(item.embed?.processing?.transcribe ? { transcription: item.embed.processing.transcribe } : {}),
            createdAt: isoDate(item.record.createdAt),
          });
        }
        if (!page.cursor) break;
        cursor = page.cursor;
      }
      return out;
    } catch (err) {
      toAntiphonyError(err);
    }
  }

  async requestTranscript(input: { replyUri: AtUri; actingDid: `did:${string}` }): Promise<void> {
    try {
      await this.withTenantRegistration(() =>
        this.client.reprocessPost(
          { id: postIdFromUri(input.replyUri), processing: { transcribe: true } },
          { actor: input.actingDid, actorDid: input.actingDid },
        ),
      );
    } catch (err) {
      toAntiphonyError(err);
    }
  }

  async playbackUrl(postUri: AtUri): Promise<string | undefined> {
    try {
      return (await this.withTenantRegistration(() => this.client.getPost(postIdFromUri(postUri))))
        .embed?.url ?? undefined;
    } catch (err) {
      toAntiphonyError(err);
    }
  }

  async recording(postUri: AtUri, range?: string): Promise<Response | null> {
    const url = await this.playbackUrl(postUri);
    if (!url) return null;
    const res = await fetch(url, { ...(range ? { headers: { range } } : {}), signal: AbortSignal.timeout(15_000) });
    if (res.ok) return res;
    if (res.status === 404 || res.status === 410) return null;
    throw new AntiphonyError(`a recording answered ${res.status}`, res.status, "RECORDING_UNAVAILABLE");
  }

  async createReply(input: {
    promptUri: AtUri;
    promptCid: string;
    space: SpaceKey;
    audioBlob: Blob;
    actingDid: `did:${string}`;
    spaceAuthor: SpaceAuthor;
    text?: string;
  }): Promise<string> {
    try {
      const audioRef = await this.uploadToSpace(input.audioBlob, input.actingDid, input.space);
      const idempotencyKey = crypto.randomUUID();
      const created = await this.withTenantRegistration(() =>
        this.client.createPost(
          {
            text: input.text ?? "",
            embed: { $type: EMBED_NSID.Audio, audio: audioRef },
            reply: {
              root: { uri: input.promptUri, cid: input.promptCid },
              parent: { uri: input.promptUri, cid: input.promptCid },
            },
            // Off unless asked for, and everything Bardcast does with a reply reads its words.
            processing: { transcribe: true },
            spaceAuthor: input.spaceAuthor,
          },
          {
            actor: input.actingDid,
            actorDid: input.actingDid,
            idempotencyKey,
          },
        ),
      );
      assertAuthorSegment(created.uri, input.spaceAuthor, input.actingDid);
      return created.uri;
    } catch (err) {
      toAntiphonyError(err);
    }
  }

  async deleteReply(replyUri: AtUri): Promise<void> {
    try {
      // Nothing is ever posted under a reply, so there's nothing below it to lose.
      const { complete } = await this.withTenantRegistration(() => this.client.deletePost({ id: postIdFromUri(replyUri), replies: "keep" }));
      if (!complete) throw new AntiphonyError(`${replyUri} isn't deleted yet`, 502, "DELETE_PENDING");
    } catch (err) {
      if (err instanceof AntiphonyClientError && err.status === 404) return;
      toAntiphonyError(err);
    }
  }

  async listPrompts(actingDid: string): Promise<AtUri[]> {
    const out: AtUri[] = [];
    let cursor: string | undefined;
    try {
      for (let guard = 0; guard < 50; guard++) {
        const page = await this.withTenantRegistration(() => this.client.listPosts({ kind: "prompt", limit: 100, ...(cursor ? { cursor } : {}) }, { actor: actingDid, actorDid: actingDid }));
        out.push(...page.posts.map((p) => p.uri));
        if (!page.cursor) break;
        cursor = page.cursor;
      }
      return out;
    } catch (err) {
      toAntiphonyError(err);
    }
  }

  async deletePrompt(promptUri: AtUri): Promise<boolean> {
    try {
      return (await this.withTenantRegistration(() => this.client.deletePost({ id: postIdFromUri(promptUri), replies: "delete" }))).complete;
    } catch (err) {
      if (err instanceof AntiphonyClientError && err.status === 404) return true;
      toAntiphonyError(err);
    }
  }

  async deleteSpace(space: SpaceKey): Promise<boolean> {
    try {
      const { deleted } = await this.withTenantRegistration(() => this.client.deleteSpace({ type: space.type, skey: space.skey }));
      this.ensured.delete(`${space.type}/${space.skey}`);
      return deleted;
    } catch (err) {
      toAntiphonyError(err);
    }
  }

  // --- SpaceRecordings: recordings kept in players' own accounts ---------------

  async take({ uri, cid, pass }: { uri: string; cid: string; pass: string }): Promise<void> {
    try {
      await this.withTenantRegistration(() => this.client.registerPost({ uri, cid, delegationToken: pass, processing: { transcribe: true } }));
    } catch (err) {
      toAntiphonyError(err);
    }
  }

  async read(uri: string): Promise<SpaceRecording | null> {
    try {
      const { embed } = await this.withTenantRegistration(() => this.client.getRemotePost(uri));
      return {
        ...(embed?.url ? { audioUrl: embed.url } : {}),
        ...(embed?.transcript?.text ? { transcript: embed.transcript.text } : {}),
        ...(embed?.processing?.transcribe ? { transcription: embed.processing.transcribe } : {}),
      };
    } catch (err) {
      if (err instanceof AntiphonyClientError && (err.status === 404 || err.status === 410)) return null;
      toAntiphonyError(err);
    }
  }

  async forget(uri: string): Promise<void> {
    try {
      await this.withTenantRegistration(() => this.client.unregisterPost({ uri }));
    } catch (err) {
      toAntiphonyError(err);
    }
  }

  async copiesIn(space: string): Promise<string[]> {
    try {
      return (await this.withTenantRegistration(() => this.client.listRemotePosts({ space, limit: 100 }))).posts.map((p) => p.uri);
    } catch (err) {
      toAntiphonyError(err);
    }
  }

  async spaces(): Promise<string[]> {
    const found = new Set<string>();
    let cursor: string | undefined;
    try {
      for (let guard = 0; guard < 50; guard++) {
        const page = await this.withTenantRegistration(() => this.client.listRemotePosts({ limit: 100, ...(cursor ? { cursor } : {}) }));
        for (const { uri } of page.posts) {
          const space = spaceOfRecordUri(uri);
          const type = space && parseSpaceUri(space)?.type;
          if (type && (Object.values(SpaceTypes) as string[]).includes(type)) found.add(space!);
        }
        if (!page.cursor) break;
        cursor = page.cursor;
      }
      return [...found];
    } catch (err) {
      toAntiphonyError(err);
    }
  }

  async recheck({ space, pass }: { space: string; pass: string }): Promise<void> {
    try {
      await this.withTenantRegistration(() => this.client.recheckRemoteSpace({ space, delegationToken: pass }));
    } catch (err) {
      toAntiphonyError(err);
    }
  }
}
