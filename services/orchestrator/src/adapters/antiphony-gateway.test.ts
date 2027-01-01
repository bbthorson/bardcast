import { describe, expect, it, beforeEach } from "vitest";
import { verifySignature } from "@atproto/crypto";
import { XRPC_NSID } from "@phonicfactory/antiphony-shared/nsid";
import { AntiphonyError } from "../ports/antiphony-gateway.js";
import { deriveP256PublicKeyMultibase } from "./atproto/did-document.js";
import {
  authorSegmentOfUri,
  buildAntiphonyClient,
  buildAntiphonyServiceAuthSigner,
  ClientAntiphonyGateway,
  postIdFromUri,
} from "./antiphony-gateway.js";

/**
 * Integration test: drive ClientAntiphonyGateway + published `@phonicfactory/antiphony-client`
 * against a mock Antiphony XRPC server (`/xrpc/dev.antiphony.audio.*`), asserting:
 *  - ES256 AT Protocol signed service-auth JWTs (`Authorization: Bearer <jwt>` with `iss`, `aud`, `lxm`)
 *  - Acting-actor headers (`x-antiphony-acting-actor`, `x-antiphony-acting-actor-did`)
 *  - Space creation (`putSpace`), space-scoped audio upload (`uploadAudio` + `AUDIO_PLACEMENT` guard)
 *  - Prompt & reply creation (`createPost` + `SPACE_AUTHOR_IGNORED` + `REPLY_CID_MISMATCH`)
 *  - Paginated thread reads (`getThread`) and playback URL hydration (`getPost`)
 */

const APP_DID = "did:web:bardcast.app" as const;
const ANTIPHONY_DID = "did:web:api.antiphony.dev";
const SPACE = { type: "app.bardcast.space.campaign", skey: "campaign.thornwood" };
const PROMPT_CID = "bafypostcid";
const BASE_URL = "http://mock-antiphony";

interface Captured {
  path: string;
  search: string;
  method: string;
  headers: Record<string, string | undefined>;
  body: string;
}

function decodeJwtPayload(jwt: string): { header: Record<string, unknown>; payload: Record<string, unknown> } {
  const [h, p] = jwt.split(".");
  const dec = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as Record<string, unknown>;
  return { header: dec(h!), payload: dec(p!) };
}

function postUri(rkey: string, space?: { type: string; skey: string }, author: string = APP_DID): string {
  return space
    ? `at:space/${APP_DID}/${space.type}/${space.skey}/${author}/dev.antiphony.audio.post/${rkey}`
    : `at://${APP_DID}/dev.antiphony.audio.post/${rkey}`;
}

async function generateTestJwk(): Promise<string> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return JSON.stringify(jwk);
}

describe("ClientAntiphonyGateway (XRPC via @phonicfactory/antiphony-client + ES256 service-auth)", () => {
  let captured: Captured[];
  let uploadedElsewhere: { type: string; skey: string } | undefined;
  let ignoresSpaceAuthor: boolean;

  beforeEach(() => {
    captured = [];
    uploadedElsewhere = undefined;
    ignoresSpaceAuthor = false;
  });

  function createMockFetch(): typeof fetch {
    const replies: Array<{ uri: string; cid: string; authorId: string; authorDid?: string; text: string; url: string }> = [];

    return async (input, init = {}) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      const method = init.method ?? "GET";
      const headers: Record<string, string | undefined> = {};
      if (init.headers) {
        if (init.headers instanceof Headers) {
          init.headers.forEach((v, k) => {
            headers[k.toLowerCase()] = v;
          });
        } else if (Array.isArray(init.headers)) {
          for (const [k, v] of init.headers) headers[k.toLowerCase()] = v;
        } else {
          for (const [k, v] of Object.entries(init.headers)) headers[k.toLowerCase()] = String(v);
        }
      }
      const body = typeof init.body === "string" ? init.body : "";
      captured.push({ path: url.pathname, search: url.search, method, headers, body });

      if (url.pathname === `/xrpc/${XRPC_NSID.PutSpace}`) {
        const req = JSON.parse(body) as { type: string; skey: string; readPolicy: string; writePolicy: string };
        return new Response(
          JSON.stringify({
            type: req.type,
            skey: req.skey,
            readPolicy: req.readPolicy,
            writePolicy: req.writePolicy,
            createdAt: "2026-12-06T00:00:00Z",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url.pathname === `/xrpc/${XRPC_NSID.UploadAudio}`) {
        const spaceType = url.searchParams.get("spaceType");
        const skey = url.searchParams.get("skey");
        const actualSpace = uploadedElsewhere ?? (spaceType && skey ? { type: spaceType, skey } : undefined);
        return new Response(
          JSON.stringify({
            blob: { $type: "blob", ref: { $link: "bafyaudio123" }, mimeType: headers["content-type"] ?? "audio/webm", size: 4 },
            ...(actualSpace ? { space: actualSpace } : {}),
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url.pathname === `/xrpc/${XRPC_NSID.CreatePost}`) {
        const req = JSON.parse(body) as {
          text: string;
          title?: string;
          reply?: { root: { uri: string; cid: string }; parent: { uri: string; cid: string } };
          space?: { type: string; skey: string };
          spaceAuthor?: "authority" | "actor";
        };
        const actingDid = headers["x-antiphony-acting-actor-did"] ?? APP_DID;
        const author = !ignoresSpaceAuthor && req.spaceAuthor === "actor" ? actingDid : APP_DID;

        if (req.reply) {
          if (req.reply.root.cid !== PROMPT_CID || req.reply.parent.cid !== PROMPT_CID) {
            return new Response(
              JSON.stringify({ error: "REPLY_CID_MISMATCH", message: "Prompt CID mismatch" }),
              { status: 400, headers: { "content-type": "application/json" } },
            );
          }
          const rkey = `r${replies.length + 1}`;
          const uri = postUri(rkey, SPACE, author);
          replies.push({
            uri,
            cid: `bafy${rkey}`,
            authorId: actingDid,
            authorDid: actingDid,
            text: req.text,
            url: `https://signed.antiphony.test/${rkey}.webm`,
          });
          return new Response(JSON.stringify({ uri, cid: `bafy${rkey}` }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }

        const uri = postUri("p1", req.space, author);
        return new Response(JSON.stringify({ uri, cid: PROMPT_CID }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }

      if (url.pathname === `/xrpc/${XRPC_NSID.GetPost}`) {
        const id = url.searchParams.get("id") ?? "p1";
        return new Response(
          JSON.stringify({
            uri: postUri(id, SPACE, APP_DID),
            cid: PROMPT_CID,
            kind: "prompt",
            authorId: APP_DID,
            authorDid: APP_DID,
            record: { text: "The tavern hushes.", title: "Scene 1", createdAt: "2026-12-06T00:00:00Z" },
            embed: { url: `https://signed.antiphony.test/${id}.mp3` },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url.pathname === `/xrpc/${XRPC_NSID.ReprocessPost}`) {
        return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
      }

      if (url.pathname === `/xrpc/${XRPC_NSID.GetThread}`) {
        return new Response(
          JSON.stringify({
            parent: {
              uri: postUri("p1", SPACE, APP_DID),
              cid: PROMPT_CID,
              kind: "prompt",
              authorId: APP_DID,
              record: { text: "Scene 1", createdAt: "2026-12-06T00:00:00Z" },
            },
            replies: replies.map((r) => ({
              uri: r.uri,
              cid: r.cid,
              kind: "reply",
              authorId: r.authorId,
              authorDid: r.authorDid,
              record: { text: r.text, createdAt: "2026-12-06T00:01:00Z" },
              embed: { url: r.url, transcript: { text: r.text }, processing: { transcribe: "ready" } },
            })),
            cursor: null,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response(JSON.stringify({ error: "NotFound", message: `Unknown route ${url.pathname}` }), {
        status: 404,
      });
    };
  }

  it("signs every XRPC call with ES256 service-auth JWTs and executes prompt -> reply -> listReplies", async () => {
    const jwk = await generateTestJwk();
    const client = buildAntiphonyClient({
      baseUrl: BASE_URL,
      auth: {
        appDid: APP_DID,
        serviceAuthKey: jwk,
        antiphonyServiceDid: ANTIPHONY_DID,
      },
      fetch: createMockFetch(),
    });
    const gw = new ClientAntiphonyGateway(client);

    const prompt = await gw.createPrompt({
      title: "Scene 1",
      scene: "The tavern hushes.",
      audio: new Blob([new Uint8Array([1, 2, 3, 4])], { type: "audio/mpeg" }),
      actingDid: "did:plc:dm",
      space: SPACE,
      spaceAuthor: "actor",
    });

    expect(prompt.cid).toBe(PROMPT_CID);
    expect(postIdFromUri(prompt.uri)).toBe("p1");
    expect(authorSegmentOfUri(prompt.uri)).toBe("did:plc:dm");
    expect(prompt.audioUrl).toBe("https://signed.antiphony.test/p1.mp3");

    // Verify ES256 JWT claims on putSpace (sent in Authorization: Bearer on @phonicfactory/antiphony-client 0.3.0)
    const putSpaceCall = captured.find((c) => c.path === `/xrpc/${XRPC_NSID.PutSpace}`);
    const authHeader = putSpaceCall?.headers["authorization"] ?? "";
    expect(authHeader).toMatch(/^Bearer [^.]+\.[^.]+\.[^.]+$/);
    const serviceJwt = authHeader.slice("Bearer ".length);
    const putJwt = decodeJwtPayload(serviceJwt);
    expect(putJwt.header).toMatchObject({ alg: "ES256", kid: "atproto" });
    expect(putJwt.payload).toMatchObject({ iss: APP_DID, aud: ANTIPHONY_DID, lxm: XRPC_NSID.PutSpace });

    const createCall = captured.find((c) => c.path === `/xrpc/${XRPC_NSID.CreatePost}`);
    expect(createCall?.headers["x-antiphony-acting-actor"]).toBe("did:plc:dm");
    expect(createCall?.headers["x-antiphony-acting-actor-did"]).toBe("did:plc:dm");
    expect(createCall?.headers["idempotency-key"]).toBeTruthy();

    const replyUri = await gw.createReply({
      promptUri: prompt.uri,
      promptCid: prompt.cid,
      space: SPACE,
      audioBlob: new Blob([new Uint8Array([5, 6, 7, 8])], { type: "audio/webm" }),
      actingDid: "did:plc:alice",
      spaceAuthor: "actor",
      text: "I draw my blade.",
    });
    expect(authorSegmentOfUri(replyUri)).toBe("did:plc:alice");
    // Antiphony transcribes only what it's asked to; without this every spoken answer waits forever.
    const replyCall = captured.filter((c) => c.path === `/xrpc/${XRPC_NSID.CreatePost}`)[1]!;
    expect(JSON.parse(replyCall.body)).toMatchObject({ processing: { transcribe: true } });

    await gw.requestTranscript({ replyUri, actingDid: "did:plc:alice" });
    const again = captured.find((c) => c.path === `/xrpc/${XRPC_NSID.ReprocessPost}`)!;
    expect(JSON.parse(again.body)).toEqual({ id: "r1", processing: { transcribe: true } });
    expect(again.headers["x-antiphony-acting-actor"]).toBe("did:plc:alice");

    const listed = await gw.listReplies(prompt.uri);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.authorDid).toBe("did:plc:alice");
    expect(listed[0]?.transcript).toBe("I draw my blade.");
    expect(listed[0]?.transcription).toBe("ready");
    expect(listed[0]?.audioUrl).toBe("https://signed.antiphony.test/r1.webm");

    const playback = await gw.playbackUrl(prompt.uri);
    expect(playback).toBe("https://signed.antiphony.test/p1.mp3");
  });

  it("deletes a reply, and takes one that's already gone as done", async () => {
    const answers = [{ status: "deleted", complete: true, deleted: [], kept: [] }, null, { status: "pending", complete: false, deleted: [], kept: [] }];
    const asked: unknown[] = [];
    const client = buildAntiphonyClient({
      baseUrl: BASE_URL,
      auth: {},
      fetch: async (input, init) => {
        expect(new URL(String(input)).pathname).toBe(`/xrpc/${XRPC_NSID.DeletePost}`);
        asked.push(JSON.parse(init!.body as string));
        const body = answers.shift();
        return new Response(JSON.stringify(body ?? { error: "RecordNotFound", message: "no" }), { status: body ? 200 : 404, headers: { "content-type": "application/json" } });
      },
    });
    const gw = new ClientAntiphonyGateway(client);
    const uri = postUri("r9", SPACE, "did:plc:alice");
    await gw.deleteReply(uri);
    await gw.deleteReply(uri);
    expect(asked[0]).toEqual({ id: "r9", replies: "keep" });
    await expect(gw.deleteReply(uri)).rejects.toMatchObject({ code: "DELETE_PENDING" });
  });

  it("lists what somebody asked, and deletes a question with its replies, and its space", async () => {
    const asked: unknown[] = [];
    const answers: Array<[number, object]> = [
      [200, { posts: [{ uri: postUri("p1", SPACE, "did:plc:dm") }], cursor: "next" }],
      [200, { posts: [{ uri: postUri("p2", SPACE, "did:plc:dm") }] }],
      [200, { status: "pending", complete: false, deleted: [], kept: [] }],
      [404, { error: "RecordNotFound", message: "no" }],
      [200, { deleted: true }],
      [409, { error: "SPACE_NOT_EMPTY", message: "still holds posts" }],
    ];
    const gw = new ClientAntiphonyGateway(
      buildAntiphonyClient({
        baseUrl: BASE_URL,
        auth: {},
        fetch: async (input, init = {}) => {
          const url = new URL(String(input));
          asked.push([url.pathname.split(".").at(-1), typeof init.body === "string" ? JSON.parse(init.body) : Object.fromEntries(url.searchParams), new Headers(init.headers).get("x-antiphony-acting-actor")]);
          const [status, body] = answers.shift()!;
          return Response.json(body, { status });
        },
      }),
    );
    expect(await gw.listPrompts("did:plc:dm")).toEqual(["p1", "p2"].map((id) => postUri(id, SPACE, "did:plc:dm")));
    expect([await gw.deletePrompt(postUri("p1", SPACE, "did:plc:dm")), await gw.deletePrompt(postUri("p1", SPACE, "did:plc:dm"))]).toEqual([false, true]);
    expect(await gw.deleteSpace(SPACE)).toBe(true);
    await expect(gw.deleteSpace(SPACE)).rejects.toMatchObject({ status: 409 });
    expect(asked.slice(0, 5)).toEqual([
      ["listPosts", { kind: "prompt", limit: "100" }, "did:plc:dm"],
      ["listPosts", { kind: "prompt", limit: "100", cursor: "next" }, "did:plc:dm"],
      ["deletePost", { id: "p1", replies: "delete" }, null],
      ["deletePost", { id: "p1", replies: "delete" }, null],
      ["deleteSpace", { type: SPACE.type, skey: SPACE.skey }, null],
    ]);
  });

  it("refuses audio whose bytes already live in a different space (AUDIO_PLACEMENT)", async () => {
    uploadedElsewhere = { type: "app.bardcast.space.campaign", skey: "campaign.other" };
    const client = buildAntiphonyClient({
      baseUrl: BASE_URL,
      auth: {},
      fetch: createMockFetch(),
    });
    const gw = new ClientAntiphonyGateway(client);

    await expect(
      gw.createReply({
        promptUri: postUri("p1", SPACE, "did:plc:dm"),
        promptCid: PROMPT_CID,
        space: SPACE,
        audioBlob: new Blob([new Uint8Array([1, 2])], { type: "audio/webm" }),
        actingDid: "did:plc:alice",
        spaceAuthor: "actor",
      }),
    ).rejects.toMatchObject({ name: "AntiphonyError", status: 409, code: "AUDIO_PLACEMENT" });
  });

  it("refuses a member post whose URI doesn't carry the acting DID (SPACE_AUTHOR_IGNORED)", async () => {
    ignoresSpaceAuthor = true;
    const client = buildAntiphonyClient({
      baseUrl: BASE_URL,
      auth: {},
      fetch: createMockFetch(),
    });
    const gw = new ClientAntiphonyGateway(client);

    await expect(
      gw.createPrompt({
        title: "Scene 1",
        actingDid: "did:plc:dm",
        space: SPACE,
        spaceAuthor: "actor",
      }),
    ).rejects.toMatchObject({ name: "AntiphonyError", status: 502, code: "SPACE_AUTHOR_IGNORED" });
  });

  it("wraps AntiphonyClientError as AntiphonyError on REPLY_CID_MISMATCH", async () => {
    const client = buildAntiphonyClient({
      baseUrl: BASE_URL,
      auth: {},
      fetch: createMockFetch(),
    });
    const gw = new ClientAntiphonyGateway(client);

    await expect(
      gw.createReply({
        promptUri: postUri("p1", SPACE, "did:plc:dm"),
        promptCid: "bafywrongcid",
        space: SPACE,
        audioBlob: new Blob([new Uint8Array([1, 2])], { type: "audio/webm" }),
        actingDid: "did:plc:alice",
        spaceAuthor: "actor",
      }),
    ).rejects.toBeInstanceOf(AntiphonyError);
  });

  it("auto-registers once via dev.antiphony.tenant.register and retries on unregistered 403", async () => {
    const jwk = await generateTestJwk();
    let registered = false;
    const baseMock = createMockFetch();
    const mockFetch: typeof fetch = async (input, init = {}) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      if (url.pathname === "/xrpc/dev.antiphony.tenant.register") {
        await baseMock(input, init);
        registered = true;
        return new Response(
          JSON.stringify({ did: APP_DID, displayName: "Bardcast", createdAt: "2026-12-21T00:00:00Z" }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (!registered) {
        captured.push({
          path: url.pathname,
          search: url.search,
          method: init.method ?? "GET",
          headers: {},
          body: "",
        });
        return new Response(
          JSON.stringify({
            error: "Forbidden",
            message: "Application DID is not registered; call dev.antiphony.tenant.register first",
          }),
          { status: 403, headers: { "content-type": "application/json" } },
        );
      }
      return baseMock(input, init);
    };

    const client = buildAntiphonyClient({
      baseUrl: BASE_URL,
      auth: { appDid: APP_DID, serviceAuthKey: jwk, antiphonyServiceDid: ANTIPHONY_DID },
      fetch: mockFetch,
    });
    const gw = new ClientAntiphonyGateway(client, "Bardcast");

    await gw.ensureSpace(SPACE);
    await gw.createPrompt({
      title: "Scene 1",
      actingDid: "did:plc:dm",
      space: SPACE,
      spaceAuthor: "actor",
    });

    const registrations = captured.filter((c) => c.path === "/xrpc/dev.antiphony.tenant.register");
    expect(registrations).toHaveLength(1);
    const reg = registrations[0]!;
    expect(reg.method).toBe("POST");
    expect(JSON.parse(reg.body)).toEqual({ displayName: "Bardcast" });

    const authHeader = reg.headers["authorization"];
    expect(authHeader).toMatch(/^Bearer /);
    const { header, payload } = decodeJwtPayload(authHeader!.slice("Bearer ".length));
    expect(header.alg).toBe("ES256");
    expect(payload.iss).toBe(APP_DID);
    expect(payload.aud).toBe(ANTIPHONY_DID);
    expect(payload.lxm).toBe("dev.antiphony.tenant.register");
  });

  it("does not trigger tenant registration on unrelated 403 errors", async () => {
    const jwk = await generateTestJwk();
    const mockFetch: typeof fetch = async (input, init = {}) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      captured.push({
        path: url.pathname,
        search: url.search,
        method: init.method ?? "GET",
        headers: {},
        body: "",
      });
      return new Response(
        JSON.stringify({
          error: "Forbidden",
          message: "Application DID is not allowed on this deployment",
        }),
        { status: 403, headers: { "content-type": "application/json" } },
      );
    };

    const client = buildAntiphonyClient({
      baseUrl: BASE_URL,
      auth: { appDid: APP_DID, serviceAuthKey: jwk, antiphonyServiceDid: ANTIPHONY_DID },
      fetch: mockFetch,
    });
    const gw = new ClientAntiphonyGateway(client);

    await expect(gw.ensureSpace(SPACE)).rejects.toMatchObject({
      name: "AntiphonyError",
      status: 403,
    });
    expect(captured.filter((c) => c.path === "/xrpc/dev.antiphony.tenant.register")).toHaveLength(0);
  });

  it("emits canonical low-S ES256 JWT signatures accepted by strict @atproto/crypto verifySignature", async () => {
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const jwkJson = JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey));
    const pkcs8B64 = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64");
    const pemLines = pkcs8B64.match(/.{1,64}/g) ?? [];
    const pem = `-----BEGIN PRIVATE KEY-----\n${pemLines.join("\n")}\n-----END PRIVATE KEY-----`;
    const didKey = `did:key:${await deriveP256PublicKeyMultibase(jwkJson)}`;

    for (const serviceAuthKey of [jwkJson, pem]) {
      const signer = buildAntiphonyServiceAuthSigner({
        appDid: APP_DID,
        serviceAuthKey,
        antiphonyServiceDid: ANTIPHONY_DID,
      });
      expect(signer).toBeDefined();

      // 32 signatures per key format (64 total): P(missing high-S) = 2^-64.
      for (let i = 0; i < 32; i++) {
        const jwt = await signer!({ kind: "xrpc", lxm: XRPC_NSID.PutSpace });
        const [h, p, s] = jwt.split(".");
        expect(h && p && s).toBeTruthy();
        const signingInput = new TextEncoder().encode(`${h}.${p}`);
        const sigBytes = new Uint8Array(Buffer.from(s!, "base64url"));
        expect(sigBytes.byteLength).toBe(64);
        // No allowMalleableSig: matches Antiphony's strict verifyAtprotoServiceAuth check.
        expect(await verifySignature(didKey, signingInput, sigBytes)).toBe(true);
      }
    }
  });
});

describe("recordings kept in players' own accounts", () => {
  const SPACE_URI = "at:space/did:plc:alice/app.bardcast.space.player/3kspace";
  const REMOTE = `${SPACE_URI}/did:plc:alice/dev.antiphony.audio.post/3k`;
  const answering = (answer: (method: string, body: unknown, query: URLSearchParams) => Response) => {
    const asked: [string, unknown][] = [];
    const client = buildAntiphonyClient({
      baseUrl: BASE_URL,
      auth: {},
      fetch: async (input, init = {}) => {
        const url = new URL(String(input));
        const method = url.pathname.split(".").at(-1)!;
        const body = typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
        asked.push([method, body]);
        return answer(method, body, url.searchParams);
      },
    });
    return { gateway: new ClientAntiphonyGateway(client), asked };
  };

  it("has Antiphony read and transcribe one on the player's pass", async () => {
    const { gateway, asked } = answering(() => Response.json({}));
    await gateway.take({ uri: REMOTE, cid: "bafy", pass: "a.b.c" });
    await gateway.recheck({ space: SPACE_URI, pass: "d.e.f" });
    await gateway.forget(REMOTE);
    expect(asked).toEqual([
      ["registerPost", { uri: REMOTE, cid: "bafy", delegationToken: "a.b.c", processing: { transcribe: true } }],
      ["recheckRemoteSpace", { space: SPACE_URI, delegationToken: "d.e.f" }],
      ["unregisterPost", { uri: REMOTE }],
    ]);
  });

  it("reads what Antiphony has, or nothing once it's gone", async () => {
    const embed = { url: "https://signed/1", transcript: { text: "Hello." }, processing: { transcribe: "ready" } };
    expect(await answering(() => Response.json({ uri: REMOTE, embed })).gateway.read(REMOTE)).toEqual({ audioUrl: "https://signed/1", transcript: "Hello.", transcription: "ready" });
    for (const status of [404, 410]) {
      expect(await answering(() => Response.json({ error: "Gone", message: "removed" }, { status })).gateway.read(REMOTE)).toBeNull();
    }
    await expect(answering(() => Response.json({ error: "Oops" }, { status: 500 })).gateway.read(REMOTE)).rejects.toMatchObject({ status: 500 });
  });

  it("says what it still has from one space", async () => {
    const { gateway } = answering((_, __, query) => Response.json({ posts: query.get("space") === SPACE_URI ? [{ uri: REMOTE }] : [] }));
    expect([await gateway.copiesIn(SPACE_URI), await gateway.copiesIn(`${SPACE_URI}x`)]).toEqual([[REMOTE], []]);
  });

  it("lists each player's space and each of a campaign's once, and no other app's or kind", async () => {
    const { gateway } = answering((_, __, query) =>
      query.get("cursor")
        ? Response.json({ posts: [{ uri: REMOTE.replace(/3k$/, "3m") }, { uri: REMOTE.replace("space.player", "space.campaign") }, { uri: REMOTE.replace("space.player", "space.whisper") }, { uri: "at://did:plc:bob/dev.antiphony.audio.post/3k" }] })
        : Response.json({ posts: [{ uri: REMOTE }, { uri: REMOTE.replace("space.player", "space.playerTest") }], cursor: "next" }),
    );
    expect(await gateway.spaces()).toEqual([SPACE_URI, ...["space.campaign", "space.whisper"].map((type) => SPACE_URI.replace("space.player", type))]);
  });
});
