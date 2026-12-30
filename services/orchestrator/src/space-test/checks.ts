import { randomBytes } from "node:crypto";
import type { AntiphonyClient } from "@phonicfactory/antiphony-client";
import { BlobPermission } from "@atproto/oauth-scopes";
import { P256Keypair } from "@atproto/crypto";
import { nsid } from "@bardcast/domain";
import { spaceScope } from "@phonicfactory/atproto-cf-auth/spaces";

/**
 * Can a player's recordings live in a private space on their own PDS, with
 * Antiphony still transcribing them (docs/spaces-beta-readiness.md, "What's
 * next")? Each check says what it tried and what came back. Not part of the
 * app: `main.ts` runs it on your own machine, on an account you choose.
 *
 * The space has its own type, so nothing here touches `SpaceTypes.player`,
 * whose name is sealed into every URI.
 */
const TEST_SPACE = nsid("space.playerTest");
const POST = "dev.antiphony.audio.post" as const;

/**
 * What the account is asked for. The collection is named, so the PDS doesn't
 * need the space type to be published: it only looks the type up for a scope
 * that leaves its collections out.
 */
export const OWNER_SCOPE = [
  spaceScope({ type: TEST_SPACE, collections: [POST], actions: ["read", "create", "delete"], manage: ["create", "delete"] }),
  new BlobPermission(["audio/*"]).toString(),
].join(" ");

/** What somebody else would need to try the door: reading this type of space under anyone. */
export const STRANGER_SCOPE = spaceScope({ type: TEST_SPACE, authority: "*", collections: [POST], actions: ["read"] });

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

/** A signed-in account: an OAuth session, or anything that signs requests to its PDS. */
export interface Account {
  did: string;
  fetchHandler(path: string, init?: RequestInit): Promise<Response>;
}

/** A recording this test saved, until it's deleted. */
export interface Saved {
  owner: string;
  space: string;
  uri: string;
  rkey: string;
  blob: string;
  registered: boolean;
}

interface Answer {
  status: number;
  /** The XRPC error name, when it was refused. */
  error?: string;
  body: Record<string, unknown>;
}

async function answer(res: Response): Promise<Answer> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, body, ...(typeof body["error"] === "string" ? { error: body["error"] } : {}) };
}

const said = (a: Answer) => `answered ${a.status}${a.error ? ` ${a.error}` : ""}${a.body["message"] ? `: ${String(a.body["message"])}` : ""}`;

const query = (method: string, params: Record<string, string> = {}) => `/xrpc/${method}?${new URLSearchParams(params)}`;
const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

async function must(res: Promise<Response>, what: string): Promise<Record<string, unknown>> {
  const a = await answer(await res);
  if (a.status !== 200) throw new Error(`${what}: ${said(a)}`);
  return a.body;
}

/**
 * Only a refusal counts as private. A server error, a method that isn't there
 * or a rate limit says nothing about who can get in.
 */
export function refused(a: Answer): boolean {
  const knownRefusals = ["AuthMissing", "AuthenticationRequired", "InvalidToken", "Forbidden", "NotAuthorized", "AccountNotAuthorized",
    "SpaceNotFound", "RepoNotFound", "RecordNotFound", "BlobNotFound", "InvalidRequest"];
  return a.status >= 400 && a.status < 500 && a.error !== undefined && knownRefusals.includes(a.error);
}

export class SpaceTest {
  constructor(
    private readonly opts: { antiphony?: AntiphonyClient | undefined; plcUrl?: string; pollMs?: number } = {},
  ) {}

  private async pdsOf(did: string): Promise<string> {
    if (!did.startsWith("did:plc:")) throw new Error(`This test only looks up did:plc accounts, not ${did}`);
    const doc = (await must(fetch(`${this.opts.plcUrl ?? "https://plc.directory"}/${did}`), "Looking up the account")) as {
      service?: { id: string; serviceEndpoint: string }[];
    };
    const pds = doc.service?.find((s) => s.id.endsWith("#atproto_pds"))?.serviceEndpoint;
    if (!pds) throw new Error(`${did} names no PDS`);
    return pds.replace(/\/$/, "");
  }

  /** Knock as `account`: its PDS vouches for it, and the space's host decides. */
  private async knock(account: Account, saved: Pick<Saved, "owner" | "space">): Promise<Answer> {
    const { token } = await must(
      account.fetchHandler(query("com.atproto.space.getDelegationToken", { space: saved.space })),
      "Asking their own PDS to vouch for them",
    );
    const key = await P256Keypair.create();
    return answer(
      await fetch(
        `${await this.pdsOf(saved.owner)}/xrpc/com.atproto.space.authorizeSpaceSync`,
        json({ space: saved.space, credentialKey: key.did(), delegationToken: token }),
      ),
    );
  }

  /** Remove what an interrupted run left in this account. */
  private async sweep(account: Account): Promise<number> {
    const { spaces } = (await must(
      account.fetchHandler(query("com.atproto.space.listSpaces", { spaceDid: account.did, spaceType: TEST_SPACE })),
      "Listing spaces",
    )) as { spaces: { space: string }[] };
    for (const { space } of spaces) {
      if (this.opts.antiphony) {
        const { posts } = await this.opts.antiphony.listRemotePosts({ space });
        for (const { uri } of posts) await this.opts.antiphony.unregisterPost({ uri });
      }
      await must(
        account.fetchHandler("/xrpc/com.atproto.space.clearRecords", json({ space, repo: account.did })),
        "Clearing out a space",
      );
      await must(account.fetchHandler("/xrpc/com.atproto.space.deleteSpace", json({ space })), "Deleting a space");
    }
    return spaces.length;
  }

  /** Make a space, save a recording in it, and see who can get at it. */
  async record(
    account: Account,
    audio: { bytes: Uint8Array<ArrayBuffer>; type: string },
    tell: (check: Check) => void,
    keep: (saved: Saved) => Promise<void>,
  ): Promise<void> {
    const pass = (name: string, detail: string) => tell({ name, ok: true, detail });
    const { did } = account;
    const pds = await this.pdsOf(did);

    const left = await this.sweep(account);
    if (left) pass("Cleaned up after an earlier test", `${left} old test space${left === 1 ? "" : "s"} removed`);

    const { space } = (await must(
      account.fetchHandler(
        "/xrpc/com.atproto.space.createSpace",
        json({ spaceType: TEST_SPACE, skey: randomBytes(6).toString("hex"), policy: { $type: "com.atproto.personalspace.policy" } }),
      ),
      "Making the space",
    )) as { space: string };
    pass("Made a private space in the account", space);

    const { blob } = (await must(
      account.fetchHandler("/xrpc/com.atproto.repo.uploadBlob", {
        method: "POST",
        headers: { "content-type": audio.type },
        body: audio.bytes,
      }),
      "Uploading the recording",
    )) as { blob: { ref: { $link: string }; mimeType: string; size: number } };

    const { uri, cid } = (await must(
      account.fetchHandler(
        "/xrpc/com.atproto.space.createRecord",
        json({
          space,
          repo: did,
          collection: POST,
          record: {
            $type: POST,
            text: "Bardcast space test",
            embed: { $type: "dev.antiphony.embed.audio", audio: blob },
            createdAt: new Date().toISOString(),
          },
        }),
      ),
      "Saving the recording",
    )) as { uri: string; cid: string };
    const saved: Saved = { owner: did, space, uri, rkey: uri.split("/").at(-1)!, blob: blob.ref.$link, registered: false };
    await keep(saved);
    pass("Saved the recording in it", `${Math.round(blob.size / 1024)} KB, sent as ${audio.type}, kept as ${blob.mimeType}`);

    const back = await account.fetchHandler(query("com.atproto.space.getBlob", { space, repo: did, cid: saved.blob }));
    const same = back.ok && Buffer.from(await back.arrayBuffer()).equals(Buffer.from(audio.bytes));
    tell({ name: "The account can read it back", ok: same, detail: same ? "the same recording, byte for byte" : `answered ${back.status}` });

    // First, that asking without signing in works at all; otherwise the refusals below would prove nothing.
    const open = await answer(await fetch(pds + query("com.atproto.repo.describeRepo", { repo: did })));
    if (open.status !== 200) throw new Error(`Reading the account's public page without signing in: ${said(open)}`);
    const at = { space, repo: did };
    const doors: [string, string][] = [
      ["the recording, from the space", query("com.atproto.space.getBlob", { ...at, cid: saved.blob })],
      ["the recording, as if it were public", query("com.atproto.sync.getBlob", { did, cid: saved.blob })],
      ["its record, from the space", query("com.atproto.space.getRecord", { ...at, collection: POST, rkey: saved.rkey })],
      ["its record, as if it were public", query("com.atproto.repo.getRecord", { repo: did, collection: POST, rkey: saved.rkey })],
    ];
    for (const [what, path] of doors) {
      const a = await answer(await fetch(pds + path));
      tell({ name: `Without signing in, nobody gets ${what}`, ok: refused(a), detail: said(a) });
    }

    const mine = await this.knock(account, saved);
    tell({
      name: "An app this account lets in can open the space",
      ok: mine.status === 200 && typeof mine.body["credential"] === "string",
      detail: mine.status === 200 ? "the space gave it a pass" : said(mine),
    });

    if (this.opts.antiphony) await this.transcribe(this.opts.antiphony, account, saved, cid, tell, keep);
  }

  /** Antiphony reads the recording from the account itself, on a pass that lasts a minute. */
  private async transcribe(
    antiphony: AntiphonyClient,
    account: Account,
    saved: Saved,
    cid: string,
    tell: (check: Check) => void,
    keep: (saved: Saved) => Promise<void>,
  ) {
    const name = "Antiphony transcribed it from the account";
    try {
      const { token } = (await must(
        account.fetchHandler(query("com.atproto.space.getDelegationToken", { space: saved.space })),
        "Getting a pass for Antiphony",
      )) as { token: string };
      let post = await antiphony.registerPost({ uri: saved.uri, cid, delegationToken: token, processing: { transcribe: true } });
      saved.registered = true;
      await keep(saved);
      tell({ name: "Antiphony read it from the account", ok: post.verified === "fetched", detail: `verified: ${post.verified}` });
      for (let i = 0; i < 40 && post.embed?.processing?.transcribe === "pending"; i++) {
        await new Promise((r) => setTimeout(r, this.opts.pollMs ?? 3000));
        post = await antiphony.getRemotePost(saved.uri);
      }
      const words = post.embed?.transcript?.text;
      tell({
        name,
        ok: Boolean(words),
        detail: words ? `“${words}”` : `transcription is ${post.embed?.processing?.transcribe ?? "missing"}`,
      });
    } catch (err) {
      tell({ name, ok: false, detail: (err as Error).message });
    }
  }

  /** Somebody else signed in, trying to open the space. */
  async stranger(account: Account, saved: Saved, tell: (check: Check) => void): Promise<void> {
    if (account.did === saved.owner) throw new Error("That's the account the recording is in. Sign in with a different one.");
    const a = await this.knock(account, saved);
    tell({ name: "Somebody else, signed in, can't open the space", ok: refused(a), detail: said(a) });
  }

  /** Delete the recording, then see that it's really gone. */
  async remove(account: Account, saved: Saved, tell: (check: Check) => void): Promise<void> {
    if (account.did !== saved.owner) throw new Error("Sign in with the account the recording is in to delete it.");
    const { space, rkey } = saved;
    const at = { space, repo: account.did };
    const gone = (name: string, a: Answer, error: string) => tell({ name, ok: a.error === error, detail: said(a) });

    if (saved.registered && this.opts.antiphony) {
      await this.opts.antiphony.unregisterPost({ uri: saved.uri });
      saved.registered = false;
      const still = await this.opts.antiphony.getRemotePost(saved.uri).then(
        () => "Antiphony still answers for it",
        (err: { status?: number; message: string }) => (err.status === 404 || err.status === 410 ? null : err.message),
      );
      tell({ name: "Antiphony no longer has it", ok: still === null, detail: still ?? "it says the recording was removed" });
    }

    await must(
      account.fetchHandler("/xrpc/com.atproto.space.deleteRecord", json({ ...at, collection: POST, rkey })),
      "Deleting the recording",
    );
    gone(
      "The record is gone, even for its owner",
      await answer(await account.fetchHandler(query("com.atproto.space.getRecord", { ...at, collection: POST, rkey }))),
      "RecordNotFound",
    );
    gone(
      "The recording is gone, even for its owner",
      await answer(await account.fetchHandler(query("com.atproto.space.getBlob", { ...at, cid: saved.blob }))),
      "BlobNotFound",
    );

    await must(account.fetchHandler("/xrpc/com.atproto.space.deleteSpace", json({ space })), "Deleting the space");
    gone("The space is gone", await this.knock(account, saved), "SpaceDeleted");
  }
}
