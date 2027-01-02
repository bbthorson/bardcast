import { fireSpace, rkeyOfRecordUri, spaceOfPost, type AtTheFire, type ChatSummary, type Whisper } from "@bardcast/domain";
import type { ChatMember, ChatWithCampaigns, CoreServices } from "../ports/index.js";
import { chatRole, inChat, PeopleError, runningIn } from "./chats.js";
import { reportFailure } from "./failures.js";
import { forgetRecordings } from "./forgetting.js";
import { invitedBy } from "./invites.js";
import { chatWith } from "./people.js";

/**
 * The fire an invite opens on, before anyone signs in (docs/onboarding.md): what
 * the group's called, who sent it, and the characters whose players have said yes
 * to being seen there. That's all a code ever shows somebody we don't know, so
 * anything added to it is added for anyone at all.
 *
 * They can leave a line there for whoever joins next. It's kept in a space of the
 * group's own at Antiphony, apart from every campaign: it teaches nothing, trains
 * no voice and reaches no episode. It's played through Bardcast, never from
 * Antiphony's links, so an invite that stops working stops playing it at once, and
 * nobody can read whose account it is off a link.
 */

/** What Antiphony has the lines answer, since it holds no recording that answers nothing. `getWhisper` keeps it under the chat's id. */
const FIRE = "fire";

/** Any more and nobody stands out. */
const SEATS = 3;
/** How long somebody's in a group before we ask, if they haven't said. */
const ASK_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

interface Seated {
  member: ChatMember;
  name: string;
  place: number;
}

/** Who's sitting there: whoever sent the invite, then whoever left a line last, then whoever joined last. */
async function seated(svc: CoreServices, chat: ChatWithCampaigns, sentBy: string): Promise<Seated[]> {
  const yes = chat.members
    .filter((m) => m.atFire && m.character)
    .sort((a, b) => Number(b.did === sentBy) - Number(a.did === sentBy) || (b.fireLine?.at ?? "").localeCompare(a.fireLine?.at ?? "") || b.joinedAt.localeCompare(a.joinedAt));
  const there: Seated[] = [];
  if (yes.length === 0) return there;
  // They look as they do in the campaign they're playing, which goes by their place in its party.
  const [playing] = (await runningIn(svc, chat)).sort((a, b) => b.campaign.createdAt.localeCompare(a.campaign.createdAt));
  const places = [...new Set([...(playing?.campaign.party.map((uri) => uri.slice("at://".length)) ?? []), ...chat.members.map((m) => m.did)])];
  for (const member of yes) {
    if (there.length === SEATS) break;
    const profile = await svc.store.getCharacter(member.character!);
    if (profile?.player === member.did) there.push({ member, name: profile.displayName, place: places.indexOf(member.did) });
  }
  return there;
}

/** What was said, by recording. Without the words it can still be played. */
async function wordsOf(svc: CoreServices, chatId: string): Promise<Map<string, string>> {
  try {
    const prompt = await svc.store.getWhisper(chatId, FIRE);
    const said = prompt ? await svc.antiphony.listReplies(prompt.promptUri) : [];
    return new Map(said.flatMap((r) => (r.transcript ? [[r.uri, r.transcript] as const] : [])));
  } catch (err) {
    await reportFailure(svc, "recording", chatId, err);
    return new Map();
  }
}

/** What a line is called to somebody we don't know: which recording, and not whose. */
const lineId = (uri: string) => rkeyOfRecordUri(uri);

/** The fire behind an invite, for whoever has the code. Null if it's unknown or has run out. */
export async function fireFor(svc: CoreServices, code: string): Promise<AtTheFire | null> {
  const invited = await invitedBy(svc, code);
  if (!invited) return null;
  const { chat, by } = invited;
  // Somebody who's left isn't saving anyone a seat.
  const from = chatRole(chat, by) ? (await svc.store.getHandles([by])).get(by) : undefined;
  const there = await seated(svc, chat, by);
  const words = there.some(({ member }) => member.fireLine) ? await wordsOf(svc, chat.id) : new Map<string, string>();
  const friends = there.map(({ member: { fireLine }, name, place }) => {
    const said = fireLine && words.get(fireLine.uri);
    return { name, place, ...(fireLine ? { line: { id: lineId(fireLine.uri), ...(said ? { words: said } : {}) } } : {}) };
  });
  return { group: chat.name, ...(from ? { from } : {}), friends };
}

/** A line, for whoever has the code to hear. Null if it isn't at that fire now. */
export async function hearLine(svc: CoreServices, code: string, id: string, range?: string): Promise<Response | null> {
  const invited = await invitedBy(svc, code);
  const line = invited && (await seated(svc, invited.chat, invited.by)).find(({ member }) => member.fireLine && lineId(member.fireLine.uri) === id)?.member.fireLine;
  return line ? svc.antiphony.recording(line.uri, range) : null;
}

/** What a member sees of it: who an invite of theirs would show, and what they've said themselves. */
export async function fireIn(svc: CoreServices, chat: ChatWithCampaigns, did: string): Promise<ChatSummary["fire"]> {
  const me = chat.members.find((m) => m.did === did);
  const waited = me && svc.clock().getTime() - Date.parse(me.joinedAt) >= ASK_AFTER_MS;
  return {
    ...(me?.atFire === undefined ? {} : { mine: me.atFire }),
    ...(me?.fireLine ? { line: true } : {}),
    ask: Boolean(waited && me.character && me.atFire === undefined),
    there: (await seated(svc, chat, did)).map((f) => f.name),
  };
}

const gone = (svc: CoreServices, uris: string[]) => forgetRecordings(svc, uris.map((uri) => ({ uri, onlyCopy: true })));

/** What somebody said there. Written down to be deleted before our note of it goes. `chat` is as it is with them in it. */
export async function forgetLine(svc: CoreServices, chat: ChatWithCampaigns, did: string): Promise<void> {
  const line = chat.members.find((m) => m.did === did)?.fireLine;
  if (line) await gone(svc, [line.uri]);
}

async function removeLine(svc: CoreServices, chat: ChatWithCampaigns, did: string): Promise<void> {
  await forgetLine(svc, chat, did);
  await svc.store.setFireLine(chat.id, did, null);
}

/** Say whether your character may be seen there. Only ever your own. Saying no takes down what you said there too. */
export async function sitAtTheFire(svc: CoreServices, input: { chatId: string; did: string; there: boolean }): Promise<void> {
  const { chatId, did, there } = input;
  await inChat(svc, chatId, async () => {
    const chat = await chatWith(svc, chatId, did);
    await svc.store.setAtFire(chatId, did, there);
    if (!there) await removeLine(svc, chat, did);
  });
}

/** The standing thing their lines answer. Opening it opens the group's space. */
async function fireOf(svc: CoreServices, chatId: string, did: `did:${string}`): Promise<Whisper> {
  const lit = await svc.store.getWhisper(chatId, FIRE);
  if (lit) return lit;
  const prompt = await svc.antiphony.createPrompt({ title: "At the fire", actingDid: did, space: fireSpace(crypto.randomUUID()), spaceAuthor: "authority" });
  return svc.store.claimWhisper(chatId, FIRE, { promptUri: prompt.uri, promptCid: prompt.cid, createdAt: svc.clock().toISOString() });
}

/** Leave a line there, in place of any before it. It's also saying yes to being seen. */
export async function leaveLine(svc: CoreServices, input: { chatId: string; did: `did:${string}`; audio: Blob }): Promise<void> {
  const { chatId, did, audio } = input;
  const named = (chat: ChatWithCampaigns) => {
    const me = chat.members.find((m) => m.did === did)!;
    if (!me.character) throw new PeopleError("conflict", "You need a character in this group first.");
    return me;
  };
  named(await chatWith(svc, chatId, did));
  const { promptUri, promptCid } = await fireOf(svc, chatId, did);
  const uri = await svc.antiphony.createReply({ promptUri, promptCid, space: spaceOfPost(promptUri), audioBlob: audio, actingDid: did, spaceAuthor: "actor" });
  try {
    const before = await inChat(svc, chatId, async () => {
      // They may have left while it was sent.
      const me = named(await chatWith(svc, chatId, did));
      await svc.store.setFireLine(chatId, did, { uri, at: svc.clock().toISOString() });
      await svc.store.setAtFire(chatId, did, true);
      return me.fireLine;
    });
    if (before) await gone(svc, [before.uri]);
  } catch (err) {
    await gone(svc, [uri]);
    throw err;
  }
}

/** Your own, to hear again. */
export async function myLine(svc: CoreServices, input: { chatId: string; did: string; range?: string }): Promise<Response | null> {
  const line = (await chatWith(svc, input.chatId, input.did)).members.find((m) => m.did === input.did)?.fireLine;
  return line ? svc.antiphony.recording(line.uri, input.range) : null;
}

/** Take it down, and go on sitting there. */
export async function takeLineDown(svc: CoreServices, input: { chatId: string; did: string }): Promise<void> {
  await inChat(svc, input.chatId, async () => removeLine(svc, await chatWith(svc, input.chatId, input.did), input.did));
}

/** Everything a group had there, when the group itself is going. */
export async function forgetFire(svc: CoreServices, chat: ChatWithCampaigns): Promise<void> {
  const prompt = await svc.store.getWhisper(chat.id, FIRE);
  // Each by itself, so it doesn't matter which goes first.
  await gone(svc, [...chat.members.flatMap((m) => m.fireLine?.uri ?? []), ...(prompt ? [prompt.promptUri] : [])]);
}
