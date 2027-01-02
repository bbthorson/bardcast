import { campaignSpace, parseSpaceUri, rkeyOfRecordUri, UNCLEAR_TRAIT_VALUE, spaceOfRecordUri, spaceRecordUri, spaceUri, SpaceTypes, whisperSpace, type SpaceKey, type StrongRef } from "@bardcast/domain";
import { TID } from "@atproto/common-web";
import { cidForLex, type LexValue } from "@atproto/lex-cbor";
import type { AntiphonyGateway, AntiphonyReply, SpaceAuthor } from "../ports/antiphony-gateway.js";
import type { AudioRenderer, RenderChapterInput } from "../ports/audio-renderer.js";
import type { DecideInput, DecideResult, DecisionAnswer, DecisionModel, DecisionQuestion } from "../ports/decision-model.js";
import type { IdentityProvider } from "../ports/identity-provider.js";
import { PlayerRepoError, type PlayerRepo } from "../ports/player-repo.js";
import type { CampaignSpaces } from "../ports/campaign-space.js";
import type { PlayerSpace, SpaceRecording, SpaceRecordings } from "../ports/player-space.js";
import { chapterAudioKey } from "../ports/audio-storage.js";
import type { Shelf } from "./shelf.js";

/**
 * Stand-ins for everything outside Bardcast, for the test users (index.ts).
 * Nothing here reaches the network.
 */

const BARDCAST = "did:web:bardcast.test";
export const RECORDINGS_PATH = "/test-users/recordings";

/** Recordings, really kept and played back. Nobody hears the words: a spoken answer gets a ready-made transcript. */
export class TestAntiphony implements AntiphonyGateway, SpaceRecordings {
  constructor(
    private readonly shelf: Shelf,
    private readonly baseUrl: string,
    private readonly clock: () => Date,
  ) {}

  private post(space: SpaceKey, author: string) {
    const rkey = TID.nextStr();
    return {
      rkey,
      cid: `bafytest${rkey}`,
      uri: spaceRecordUri({ authority: BARDCAST, type: space.type, key: space.skey, author, collection: "dev.antiphony.audio.post", rkey }),
    };
  }

  private async keep(rkey: string, audio: Blob): Promise<void> {
    await this.shelf.put(`recordings/${rkey}`, new Uint8Array(await audio.arrayBuffer()), audio.type || "audio/webm");
  }

  async ensureSpace(): Promise<void> {}
  async requestTranscript(): Promise<void> {}

  async createPrompt(input: { title: string; audio?: Blob; actingDid: string; space: SpaceKey; spaceAuthor: SpaceAuthor }) {
    const { rkey, uri, cid } = this.post(input.space, input.spaceAuthor === "actor" ? input.actingDid : BARDCAST);
    if (input.audio) await this.keep(rkey, input.audio);
    await this.shelf.set("prompt", uri, { uri, by: input.actingDid, title: input.title, cid, space: input.space });
    return { uri, cid, postId: rkey, title: input.title, createdAt: this.clock().toISOString() };
  }

  async createReply(input: { promptUri: string; promptCid: string; space: SpaceKey; audioBlob: Blob; actingDid: string; spaceAuthor: SpaceAuthor; text?: string }) {
    const prompt = await this.shelf.find<{ title: string; cid: string; space: SpaceKey }>("prompt", input.promptUri);
    // The same two things Antiphony refuses.
    if (prompt?.cid !== input.promptCid) throw new Error("REPLY_CID_MISMATCH");
    if (prompt.space.type !== input.space.type || prompt.space.skey !== input.space.skey) throw new Error("AUDIO_PLACEMENT");
    const { rkey, uri, cid } = this.post(input.space, input.spaceAuthor === "actor" ? input.actingDid : BARDCAST);
    await this.keep(rkey, input.audioBlob);
    const reply: AntiphonyReply = {
      uri,
      cid,
      promptUri: input.promptUri,
      author: input.actingDid,
      authorDid: input.actingDid,
      audioUrl: `${this.baseUrl}${RECORDINGS_PATH}/${rkey}`,
      transcript: input.text ?? readyMade(prompt.title),
      transcription: "ready",
      createdAt: this.clock().toISOString(),
    };
    await this.shelf.set(`reply to ${input.promptUri}`, rkey, reply);
    return uri;
  }

  async listReplies(promptUri: string) {
    return this.shelf.all<AntiphonyReply>(`reply to ${promptUri}`);
  }

  async deleteReply(replyUri: string) {
    const rkey = rkeyOfRecordUri(replyUri);
    await this.shelf.removeKey(rkey);
    await this.shelf.discard(`recordings/${rkey}`);
  }

  async listPrompts(actingDid: string) {
    return (await this.shelf.all<{ uri: string; by: string }>("prompt")).filter((p) => p.by === actingDid).map((p) => p.uri);
  }
  async deletePrompt(promptUri: string) {
    for (const { uri } of await this.listReplies(promptUri)) await this.deleteReply(uri);
    await this.shelf.remove("prompt", promptUri);
    await this.shelf.discard(`recordings/${rkeyOfRecordUri(promptUri)}`);
    return true;
  }
  async deleteSpace({ type, skey }: SpaceKey) {
    if ((await this.shelf.all<{ space: SpaceKey }>("prompt")).some(({ space }) => space.type === type && space.skey === skey)) throw new Error("SPACE_NOT_EMPTY");
    return false; // There's nothing to delete: here a space is only an address.
  }

  async playbackUrl(postUri: string) {
    const rkey = rkeyOfRecordUri(postUri);
    return (await this.recordingOf(rkey)) ? `${this.baseUrl}${RECORDINGS_PATH}/${rkey}` : undefined;
  }

  async recordingOf(rkey: string) {
    return this.shelf.get(`recordings/${rkey}`);
  }
  async recording(postUri: string) {
    const kept = await this.recordingOf(rkeyOfRecordUri(postUri));
    return kept ? new Response(kept.body, { headers: { "content-type": kept.contentType } }) : null;
  }

  // --- Recordings kept in the test users' own accounts (TestAccounts). ---
  async take({ uri }: { uri: string }) {
    const kept = await this.shelf.find<OwnRecording>("own recording", uri);
    if (!kept) throw new Error("REMOTE_RECORD_NOT_FOUND");
    await this.shelf.set("own copy", uri, { uri, transcript: kept.text ?? readyMade(kept.title) });
  }
  async read(uri: string): Promise<SpaceRecording | null> {
    const copy = await this.shelf.find<{ transcript: string }>("own copy", uri);
    const audioUrl = await this.playbackUrl(uri);
    return copy && { transcript: copy.transcript, transcription: "ready", ...(audioUrl ? { audioUrl } : {}) };
  }
  async forget(uri: string) {
    await this.shelf.remove("own copy", uri);
  }
  async copiesIn(space: string) {
    return (await this.shelf.all<{ uri: string }>("own copy")).map(({ uri }) => uri).filter((uri) => spaceOfRecordUri(uri) === space);
  }
  async spaces() {
    return [...new Set((await this.shelf.all<{ uri: string }>("own copy")).flatMap(({ uri }) => spaceOfRecordUri(uri) ?? []))];
  }
  async recheck({ space }: { space: string }) {
    for (const { uri } of await this.shelf.all<{ uri: string }>("own copy")) {
      if (spaceOfRecordUri(uri) === space && !(await this.shelf.find("own recording", uri))) await this.forget(uri);
    }
  }
}

interface OwnRecording {
  title: string;
  text?: string;
}

const SPOKEN = [
  "I hold the lantern up and go first. Somebody has to.",
  "I don't trust it, and I say so, but I follow anyway.",
  "I laugh, because if I don't I'll run.",
  "I kneel and look at the tracks before anyone treads on them.",
];

function readyMade(title: string): string {
  if (/\bname\b/i.test(title)) return "Rowan Thistle";
  if (title === "At the fire") return "Sit down before the stew's gone. And mind the dog, he bites bards.";
  return SPOKEN[Math.floor(Math.random() * SPOKEN.length)]!;
}

/** Reads by looking for an option's own name in what was said, so typing "an elf ranger" settles both. */
export class KeywordDecisionModel implements DecisionModel {
  async decide<Q extends Record<string, DecisionQuestion>>(input: DecideInput<Q>): Promise<DecideResult<Q>> {
    const said = JSON.stringify(input.state).toLowerCase();
    return Object.fromEntries(Object.entries(input.questions).map(([id, q]) => [id, answer(q, said)])) as DecideResult<Q>;
  }
}

function answer(question: DecisionQuestion, said: string): DecisionAnswer {
  if (question.type === "noul") return { type: "noul", noul: 0.5 };
  if (question.type === "score") {
    const p = 1 / question.criteria.length;
    return { type: "score", score: (question.criteria.length - 1) / 2, confidence: p, probabilities: Object.fromEntries(question.criteria.map((_, i) => [String(i), p])) };
  }
  const keys = Object.keys(question.criteria);
  const named = keys.find((k) => k !== UNCLEAR_TRAIT_VALUE && new RegExp(`\\b${k.replace(/[^a-z]+/gi, "[^a-z]*")}\\b`, "i").test(said));
  const choice = named ?? (keys.includes(UNCLEAR_TRAIT_VALUE) ? UNCLEAR_TRAIT_VALUE : keys[0]!);
  const confidence = keys.length > 1 ? 0.9 : 1;
  const rest = (1 - confidence) / Math.max(1, keys.length - 1);
  return { type: "choice", choice, confidence, probabilities: Object.fromEntries(keys.map((k) => [k, k === choice ? confidence : rest])) };
}

/** A soft hum where the voices would be, so there's something to press play on. */
export class HummingRenderer implements AudioRenderer {
  constructor(private readonly shelf: Shelf) {}

  async render(input: RenderChapterInput) {
    const seconds = 12;
    const key = chapterAudioKey(input.campaignId ?? "campaign", input.chapterId ?? "chapter");
    await this.shelf.put(key, hum(seconds), "audio/wav");
    return { audioRef: this.shelf.urlFor(key), durationSeconds: seconds };
  }

  async renderLine() {
    return { audio: new Blob([hum(2)], { type: "audio/wav" }), durationSeconds: 2 };
  }
}

export function hum(seconds: number): Uint8Array<ArrayBuffer> {
  const rate = 8000;
  const samples = rate * seconds;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => [...s].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) bytes[44 + i] = 128 + Math.round(18 * Math.sin((2 * Math.PI * 220 * i) / rate) * Math.sin((Math.PI * i) / samples));
  return bytes;
}

/** The players' own accounts, where a saved character is public. */
export class TestAccounts implements PlayerRepo, PlayerSpace {
  constructor(private readonly shelf: Shelf) {}

  /** Their sign-in runs out, until they sign in again. */
  async signOut(did: string): Promise<void> {
    await this.shelf.set("signed out", did, true);
  }
  async signIn(did: string): Promise<void> {
    await this.shelf.remove("signed out", did);
  }

  /** Everything in someone's account. */
  async records(did: string) {
    return this.shelf.all<{ uri: string; record: Record<string, unknown> }>(`account ${did}`);
  }

  async putRecord(input: { did: string; collection: string; rkey: string; record: Record<string, unknown> }): Promise<StrongRef> {
    if (await this.shelf.find("signed out", input.did)) throw new PlayerRepoError("unauthorized", "This test user's sign-in has run out.");
    const uri = `at://${input.did}/${input.collection}/${input.rkey}`;
    await this.shelf.set(`account ${input.did}`, uri, { uri, record: input.record });
    return { uri, cid: (await cidForLex(input.record as LexValue)).toString() };
  }

  async save({ did, audio, title, text, space: into }: Parameters<PlayerSpace["save"]>[0]): Promise<StrongRef | null> {
    if (await this.shelf.find("signed out", did)) return null;
    const rkey = TID.nextStr();
    const space = (into && parseSpaceUri(into)) || { authority: did, type: SpaceTypes.player, key: "self" };
    const uri = spaceRecordUri({ ...space, author: did, collection: "dev.antiphony.audio.post", rkey });
    if (audio) await this.shelf.put(`recordings/${rkey}`, new Uint8Array(await audio.arrayBuffer()), audio.type || "audio/webm");
    await this.shelf.set("own recording", uri, { title, ...(text ? { text } : {}) });
    return { uri, cid: `bafytest${rkey}` };
  }
  async remove({ did, uri }: { did: string; uri: string }): Promise<void> {
    await this.pass({ did });
    await this.shelf.remove("own recording", uri);
    await this.shelf.discard(`recordings/${rkeyOfRecordUri(uri)}`);
  }
  async pass({ did }: { did: string }): Promise<string> {
    if (await this.shelf.find("signed out", did)) throw new PlayerRepoError("unauthorized", "This test user's sign-in has run out.");
    return "a pass";
  }
}

/** Campaigns' spaces in their DMs' accounts. */
export class TestCampaignSpaces implements CampaignSpaces {
  async open({ dm, campaignId, player }: { dm: string; campaignId: string; player?: string }) {
    const { type, skey } = player ? whisperSpace(crypto.randomUUID()) : campaignSpace(campaignId);
    return spaceUri({ authority: dm, type, key: skey });
  }
  async pass() {
    return "a pass";
  }
}

const COOKIE = "bardcast_test_user";
export const signInCookie = (did: string) => `${COOKIE}=${encodeURIComponent(did)}; Path=/; HttpOnly; SameSite=Lax`;
export const signOutCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;

/** Signed in as whoever the cookie says. There's no proof of anything, which is why this is only ever local, or behind a password. */
export class TestIdentity implements IdentityProvider {
  constructor(
    private readonly handleOf: (did: string) => Promise<string | undefined>,
    readonly findAccount: IdentityProvider["findAccount"],
  ) {}

  async resolveSession(headers: Headers) {
    const value = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(headers.get("cookie") ?? "")?.[1];
    if (!value) return null;
    const did = decodeURIComponent(value);
    const handle = await this.handleOf(did);
    return handle ? { did, handle, createdAt: new Date().toISOString() } : null;
  }

  async tokenForPlayer(did: string) {
    return `test-token:${did}`;
  }
}
