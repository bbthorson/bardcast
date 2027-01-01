import { parseSpaceRecordUri, SpaceTypes, campaignPath, type Prompt } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { reportFailure } from "./failures.js";
import { ingestReplies } from "./ingest-replies.js";
import { learnFromPath } from "./path.js";
import { currentPlace } from "./places.js";
import { howOftenAnswered, repliesFrom, whoAnswered } from "./private-questions.js";
import { asks } from "./prompt-answers.js";
import { partyOf, type PartyMember } from "./seats.js";
import { whosePrivateSpace } from "./space-access.js";
import { changed } from "./watching.js";

/**
 * What happens once somebody has taken their turn. A campaign is played hours
 * apart, so nobody should have to come and look: the screens that are open
 * change by themselves, the DM hears when the answers are in, and an answer is
 * read as soon as Antiphony has its words.
 */

/** An answer has just been saved. Nothing here can lose it, so nobody waits for this. */
export async function answered(svc: CoreServices, input: { campaignId: string; characterId: string; did: string; prompt: Prompt; replyUri: string }): Promise<void> {
  await Promise.all([
    tellDmIfThatsEveryone(svc, input).catch((err: unknown) => reportFailure(svc, "alerts", input.replyUri, err)),
    // Its words usually aren't ready yet: `answerHeard` reads it again when they are.
    learnFrom(svc, input),
  ]);
}

/** Antiphony has finished with a recording. If it was said in a campaign, read it now. */
export async function answerHeard(svc: CoreServices, replyUri: string): Promise<void> {
  const where = await whereSaid(svc, replyUri);
  if (!where) return;
  const { campaignId, member, prompt } = where;
  if (member && prompt) return learnFrom(svc, { campaignId, characterId: member.id, prompt, replyUri });
  // Said on the path just before the party moved on, and only now has its words. A secret, or talk at the table, teaches nothing.
  const said = (await svc.store.listTalk(campaignId)).find((t) => t.uri === replyUri);
  if (said?.as && said.settled) await learnFromPath(svc, campaignId);
  await changed(svc, campaignId);
}

async function learnFrom(svc: CoreServices, { campaignId, characterId, prompt, replyUri }: { campaignId: string; characterId: string; prompt: Prompt; replyUri: string }): Promise<void> {
  try {
    await ingestReplies(svc, { campaignId, characterId, antiphonyPromptUri: prompt.antiphonyPromptUri!, intent: prompt.intent });
    await changed(svc, campaignId);
  } catch (err) {
    await reportFailure(svc, "reading", replyUri, err);
  }
}

/** The campaign a recording was made in, who by, and the question it answers if it answers one. Null if it wasn't in a campaign, or by nobody in it. */
export async function whereSaid(svc: CoreServices, replyUri: string): Promise<{ campaignId: string; member?: PartyMember; prompt?: Prompt } | null> {
  const at = parseSpaceRecordUri(replyUri);
  if (!at) return null;
  const kept = await svc.store.findKeptAnswer(replyUri);
  const campaignId = kept?.campaignId ?? (at.type === SpaceTypes.whisper ? (await whosePrivateSpace(svc, at))?.campaignId : at.type === SpaceTypes.campaign ? at.key : undefined);
  const campaign = campaignId && (await svc.store.getCampaign(campaignId));
  if (!campaignId || !campaign) return null;
  const [party, prompts] = await Promise.all([partyOf(svc, campaignId), svc.store.listPrompts(campaignId)]);
  const member = party.find((m) => m.player === at.author);
  // A DM only ever talks as themselves.
  if (!member) return at.author === campaign.dm ? { campaignId } : null;
  if (kept) {
    const prompt = prompts.find((p) => p.antiphonyPromptUri === kept.promptUri);
    return { campaignId, member, ...(prompt ? { prompt } : {}) };
  }
  // Said in the chat, and no answer to anything.
  if ((await svc.store.listTalk(campaignId)).some((t) => t.uri === replyUri)) return { campaignId, member };
  // Antiphony holds this one, and doesn't say what it answers: look, newest question first.
  for (const prompt of prompts.filter((p) => asks(p, member)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const replies = await repliesFrom(svc, { campaignId, prompt, dm: campaign.dm }, [member]);
    if (replies.some((r) => r.uri === replyUri)) return { campaignId, member, prompt };
  }
  return { campaignId, member };
}

/**
 * Tell the DM once nobody is left to wait for. A place is one turn, however many
 * things there are to do in it. Answering again says nothing new.
 */
async function tellDmIfThatsEveryone(svc: CoreServices, { campaignId, did, prompt }: { campaignId: string; did: string; prompt: Prompt }): Promise<void> {
  const [campaign, party, place] = await Promise.all([svc.store.getCampaign(campaignId), partyOf(svc, campaignId), currentPlace(svc, campaignId)]);
  if (!campaign || campaign.dm === did) return;
  const at = { campaignId, dm: campaign.dm };
  if ((await howOftenAnswered(svc, { ...at, prompt }, did)) > 1) return;

  const uri = prompt.antiphonyPromptUri!;
  const together = new Set(place.moments.flatMap((m) => (m.promptUri ? [m.promptUri] : [])));
  const inPlace = together.has(uri);
  const turn = inPlace ? (await svc.store.listPrompts(campaignId)).filter((p) => p.antiphonyPromptUri && together.has(p.antiphonyPromptUri)) : [prompt];
  const done = await Promise.all(
    turn.map(async (p) => {
      const asked = party.filter((m) => asks(p, m));
      const has = await whoAnswered(svc, { ...at, prompt: p }, asked);
      return asked.every((m) => has.has(m.player));
    }),
  );
  if (!done.every(Boolean)) return;

  const title = inPlace ? place.name : prompt.heardBy === "party" ? prompt.title : undefined;
  await svc.engagement.notify({
    about: "answered",
    ref: `answered.${inPlace ? `${campaignId}.${place.index}` : uri}`,
    campaignTitle: campaign.title,
    // As with the question itself: what only the DM hears stays off lock screens.
    ...(title ? { title } : {}),
    url: campaignPath(campaignId),
    audience: [campaign.dm as `did:${string}`],
  });
}
