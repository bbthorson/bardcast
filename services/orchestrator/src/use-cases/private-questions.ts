import { campaignSpace, inSpaceOf, parseSpaceRecordUri, spaceOfPost, spaceOfRecordUri, SpaceTypes, type Campaign, type HeardBy, type Prompt, type SpaceKey, type StrongRef, type Whisper } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { whisperAtAntiphony } from "./antiphony-spaces.js";
import { keepInCampaign, keptReplies, privateSpace, type Reply } from "./campaign-space.js";
import { reportFailure } from "./failures.js";
import { needsSignIn } from "./own-space.js";
import type { PartyMember } from "./seats.js";

/**
 * Where a question and its answers live (docs/play.md, "Spaces"). Both are saved
 * in their speaker's own account when they can be, and otherwise with Antiphony.
 * Either way, nobody may be able to read a space that holds something they
 * weren't told:
 *
 *  - The question is in the DM's account: in the campaign's space if it was put
 *    to the whole table, and otherwise in the private space of each player asked.
 *  - An answer is in the campaign's space if the party hears it, and otherwise
 *    in that player's private one.
 *  - At Antiphony, a recording has to be in the same space as the prompt it
 *    replies to. So somebody whose account can't take their answer replies to a
 *    copy of the question there, made the first time one's needed: one copy for
 *    the table, or one in each player's whisper space.
 *
 * Everyone knows the question by its one `antiphonyPromptUri`, wherever that is.
 */

/** Whose copy the table's is, among a question's copies: no player's DID. */
const TABLE = "table";
/** The copy of a question in this player's private space, beside any they have at Antiphony. */
const inPrivate = (did: string) => `private ${did}`;

const inDmsAccount = (prompt: Prompt, dm: string) => inSpaceOf(prompt.antiphonyPromptUri ?? "", dm);

/** Asked at Antiphony of several, or of whoever joins, or not asked there at all: answers there are to a copy. */
const isCopied = (prompt: Prompt, dm: string) => prompt.whisperTo === dm || inDmsAccount(prompt, dm);

/**
 * Save the DM's question in their own account. Nothing was recorded, so Antiphony has
 * no part in it. Undefined if it can't be: the caller then asks it at Antiphony.
 */
export async function askInAccount(
  svc: CoreServices,
  input: { campaignId: string; campaign: Campaign; title: string; scene?: string; heardBy: HeardBy; /** Put to everyone, whoever they turn out to be. */ toAll: boolean; asked: Array<Pick<PartyMember, "player">> },
): Promise<StrongRef | undefined> {
  const { campaignId, campaign, title, scene, asked } = input;
  const account = svc.ownSpace?.account;
  if (!account) return undefined;
  const ask = async (space: string | undefined) => (space ? ((await account.save({ did: campaign.dm, title, ...(scene ? { text: scene } : {}), space })) ?? undefined) : undefined);
  try {
    if (input.heardBy === "party" || input.toAll) return await ask(campaign.space);
    const made = await Promise.all(asked.map(async ({ player }) => ({ player, at: await ask(await privateSpace(svc, { campaignId, campaign, did: player })) })));
    const [first, ...others] = made.flatMap(({ player, at }) => (at ? [{ player, at }] : []));
    if (!first) return undefined;
    const createdAt = svc.clock().toISOString();
    await Promise.all(others.map(({ player, at }) => svc.store.claimQuestionCopy(first.at.uri, inPrivate(player), { promptUri: at.uri, promptCid: at.cid, createdAt })));
    return first.at;
  } catch (err) {
    if (!needsSignIn(err)) await reportFailure(svc, "recording", campaignId, err);
    return undefined;
  }
}

/** Every record of the DM's questions that's in their own account, copies in players' private spaces too. */
export async function questionsInAccount(svc: CoreServices, campaignId: string, dm: string): Promise<string[]> {
  const asked = (await svc.store.listPrompts(campaignId)).filter((p) => inDmsAccount(p, dm)).map((p) => p.antiphonyPromptUri!);
  const copies = await Promise.all(asked.map(async (uri) => [...(await svc.store.listQuestionCopies(uri)).values()].map((c) => c.promptUri)));
  return [...new Set([...asked, ...copies.flat()])].filter((uri) => inSpaceOf(uri, dm));
}

/** The question's record that this player's answer names: one in a space they're in. None if it's at Antiphony. */
async function questionFor(svc: CoreServices, { campaignId, prompt, dm, did }: { campaignId: string; prompt: Prompt; dm: string; did: string }): Promise<StrongRef | undefined> {
  const { antiphonyPromptUri: uri, antiphonyPromptCid: cid } = prompt;
  if (!uri || !cid || !inDmsAccount(prompt, dm)) return undefined;
  if (parseSpaceRecordUri(uri)?.type === SpaceTypes.campaign || spaceOfRecordUri(uri) === (await svc.store.getPrivateSpace(campaignId, did))) return { uri, cid };
  const copy = (await svc.store.listQuestionCopies(uri)).get(inPrivate(did));
  return copy && { uri: copy.promptUri, cid: copy.promptCid };
}

/** A player's answer to a question, saved. Returns its uri, or null if the question isn't theirs to answer. */
export async function saveAnswer(
  svc: CoreServices,
  input: { campaignId: string; campaign: Campaign; prompt: Prompt; did: `did:${string}`; audio: Blob; text?: string },
): Promise<string | null> {
  const { campaignId, campaign, prompt, did, audio } = input;
  const { antiphonyPromptUri: promptUri, whisperTo } = prompt;
  if (!promptUri || (whisperTo && whisperTo !== did && whisperTo !== campaign.dm)) return null;
  const text = input.text ? { text: input.text } : {};
  const answers = await questionFor(svc, { campaignId, prompt, dm: campaign.dm, did });
  // Asked before the DM could say who hears: nobody was told, so only they do.
  const heardBy = prompt.heardBy ?? "dm";
  const kept = await keepInCampaign(svc, { campaignId, campaign, heardBy, did, audio, title: prompt.title, promptUri, ...(answers ? { answers } : {}), ...text });
  if (kept) return kept;

  const at = await whereToAnswer(svc, { campaignId, dm: campaign.dm as `did:${string}`, prompt, did });
  if (!at) return null;
  return svc.antiphony.createReply({
    promptUri: at.uri,
    promptCid: at.cid,
    space: at.space,
    audioBlob: audio,
    actingDid: did,
    // A player's reply is their own record at the table.
    spaceAuthor: "actor",
    ...text,
  });
}

/** At Antiphony: the prompt this player's answer replies to, and its space. */
async function whereToAnswer(
  svc: CoreServices,
  input: { campaignId: string; dm: `did:${string}`; prompt: Prompt; did: `did:${string}` },
): Promise<{ uri: string; cid: string; space: SpaceKey } | null> {
  const { campaignId, dm, prompt, did } = input;
  const { antiphonyPromptUri: uri, antiphonyPromptCid: cid, whisperTo } = prompt;
  if (!uri || !cid) return null;
  const inAccount = inDmsAccount(prompt, dm);
  // One that's in an account is copied for whoever hears the answers. Asked at Antiphony, only `whisperTo` says it's private.
  const toTable = inAccount ? prompt.heardBy === "party" : !whisperTo;
  if (!inAccount && (toTable || whisperTo === did)) return { uri, cid, space: spaceOfPost(uri) };

  const whose = toTable ? TABLE : did;
  const copy = (await svc.store.listQuestionCopies(uri)).get(whose) ?? (await makeCopy(svc, { dm, prompt, whose, uri, space: toTable ? campaignSpace(campaignId) : await whisperAtAntiphony(svc, campaignId, did) }));
  return { uri: copy.promptUri, cid: copy.promptCid, space: spaceOfPost(copy.promptUri) };
}

async function makeCopy(svc: CoreServices, input: { dm: `did:${string}`; prompt: Prompt; whose: string; uri: string; space: SpaceKey }): Promise<Whisper> {
  const { dm, prompt, whose, uri, space } = input;
  const made = await svc.antiphony.createPrompt({
    title: prompt.title,
    ...(prompt.scene !== undefined ? { scene: prompt.scene } : {}),
    // Still the DM's question, and their own record.
    actingDid: dm,
    space,
    spaceAuthor: "actor",
  });
  // Two answers sent at once would each make one: the store keeps one, and both use it.
  return svc.store.claimQuestionCopy(uri, whose, { promptUri: made.uri, promptCid: made.cid, createdAt: svc.clock().toISOString() });
}

/** Every answer to a question the whole party hears, wherever it's kept. */
export async function repliesTo(svc: CoreServices, { campaignId, prompt, dm }: AskedIn): Promise<Reply[]> {
  const uri = prompt.antiphonyPromptUri;
  if (!uri || prompt.heardBy !== "party") return [];
  return (await Promise.all([openAtAntiphony(svc, prompt, dm, uri), keptReplies(svc, { campaignId, promptUri: uri, open: true })])).flat();
}

/** What these players recorded in answer to a question, wherever it's kept. The caller says whose this reader may hear. */
export async function repliesFrom(svc: CoreServices, at: AskedIn, members: Array<Pick<PartyMember, "player">>): Promise<Reply[]> {
  const uri = at.prompt.antiphonyPromptUri;
  if (!uri || members.length === 0) return [];
  const [kept, others] = await Promise.all([keptReplies(svc, { campaignId: at.campaignId, promptUri: uri, open: at.prompt.heardBy === "party", from: members.map((m) => m.player) }), repliesAtAntiphony(svc, at, uri, members)]);
  return [...kept, ...others];
}

/** Who has answered, without looking up what they said. */
export async function whoAnswered(svc: CoreServices, at: AskedIn, members: Array<Pick<PartyMember, "player">>): Promise<Set<string>> {
  const uri = at.prompt.antiphonyPromptUri;
  if (!uri || members.length === 0) return new Set();
  const [kept, others] = await Promise.all([svc.store.listKeptAnswers(at.campaignId, uri), repliesAtAntiphony(svc, at, uri, members)]);
  return new Set([...kept.map((k) => k.player), ...others.map(by)]);
}

/** How many times this player has answered it. */
export async function howOftenAnswered(svc: CoreServices, at: AskedIn, did: string): Promise<number> {
  const uri = at.prompt.antiphonyPromptUri;
  if (!uri) return 0;
  const [kept, others] = await Promise.all([svc.store.listKeptAnswers(at.campaignId, uri), repliesAtAntiphony(svc, at, uri, [{ player: did as `did:${string}` }])]);
  return kept.filter((k) => k.player === did).length + others.length;
}

/** These players' answers that only Antiphony has. */
export const heldByAntiphony = (svc: CoreServices, at: AskedIn, dids: string[]): Promise<Reply[]> =>
  at.prompt.antiphonyPromptUri ? repliesAtAntiphony(svc, at, at.prompt.antiphonyPromptUri, dids.map((did) => ({ player: did as `did:${string}` }))) : Promise.resolve([]);

interface AskedIn {
  campaignId: string;
  prompt: Prompt;
  dm: string;
}

const by = (r: Reply) => r.authorDid ?? r.author;

/** The answers at Antiphony to a question everyone hears about: to it, or to the table's copy if it's in the DM's account. */
async function openAtAntiphony(svc: CoreServices, prompt: Prompt, dm: string, uri: string): Promise<Reply[]> {
  const at = inDmsAccount(prompt, dm) ? (await svc.store.listQuestionCopies(uri)).get(TABLE)?.promptUri : uri;
  return at ? svc.antiphony.listReplies(at) : [];
}

async function repliesAtAntiphony(svc: CoreServices, { prompt, dm }: AskedIn, uri: string, members: Array<Pick<PartyMember, "player">>): Promise<Reply[]> {
  if (prompt.heardBy === "party" || !isCopied(prompt, dm)) {
    const players = new Set<string>(members.map((m) => m.player));
    return (await openAtAntiphony(svc, prompt, dm, uri)).filter((r) => players.has(by(r)));
  }
  const copies = await svc.store.listQuestionCopies(uri);
  const answers = await Promise.all(
    members.map(async ({ player }) => {
      // A DM who plays too answers the original, if it's there: it's in their own whisper space already.
      const at = player === dm && !inDmsAccount(prompt, dm) ? uri : copies.get(player)?.promptUri;
      return at ? (await svc.antiphony.listReplies(at)).filter((r) => by(r) === player) : [];
    }),
  );
  return answers.flat();
}
