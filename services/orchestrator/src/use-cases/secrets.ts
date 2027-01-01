import { spaceOfPost, type PromptAnswer, type Whisper } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { whisperAtAntiphony } from "./antiphony-spaces.js";
import { keepInCampaign, keptReplies } from "./campaign-space.js";
import { toAnswer, type Reader } from "./prompt-answers.js";
import { partyOf } from "./seats.js";
import { reportFailure } from "./failures.js";

/**
 * The player's open line to their DM, when their account can't keep what they say. Antiphony requires every recording to
 * answer a prompt, so a player who wants to say something unprompted answers
 * this standing one. Made the first time they need it, in the space only the
 * two of them can read.
 */
async function openLine(svc: CoreServices, campaignId: string, did: `did:${string}`): Promise<Whisper> {
  const existing = await svc.store.getWhisper(campaignId, did);
  if (existing) return existing;
  const prompt = await svc.antiphony.createPrompt({
    title: "Tell your DM a secret",
    actingDid: did,
    space: await whisperAtAntiphony(svc, campaignId, did),
    // Bardcast asks this one, not the DM.
    spaceAuthor: "authority",
  });
  // Two first secrets at once would each make a line: the store keeps one, and both use it.
  return svc.store.claimWhisper(campaignId, did, { promptUri: prompt.uri, promptCid: prompt.cid, createdAt: svc.clock().toISOString() });
}

/**
 * A player tells their DM something nobody asked about. It isn't ingested: it
 * changes no trait, no quote and no chapter. It's an offer, and nothing comes of
 * it unless the DM picks it up. Returns the recording's uri.
 */
export async function tellSecret(svc: CoreServices, input: { campaignId: string; did: `did:${string}`; audio: Blob }): Promise<string> {
  const campaign = await svc.store.getCampaign(input.campaignId);
  const uri = (campaign && (await keepInCampaign(svc, { ...input, campaign, heardBy: "dm", title: "A secret for your DM" }))) ?? (await tellAtAntiphony(svc, input));
  // Told is told: a failure here must not read as "not sent" and have the player say it again.
  try {
    if (campaign) {
      await svc.engagement.notify({
        about: "secret",
        ref: uri,
        campaignTitle: campaign.title,
        url: `/campaigns/${encodeURIComponent(input.campaignId)}`,
        audience: [campaign.dm as `did:${string}`],
      });
    }
  } catch (err) {
    await reportFailure(svc, "alerts", uri, err);
  }
  return uri;
}

async function tellAtAntiphony(svc: CoreServices, input: { campaignId: string; did: `did:${string}`; audio: Blob }): Promise<string> {
  const line = await openLine(svc, input.campaignId, input.did);
  return svc.antiphony.createReply({
    promptUri: line.promptUri,
    promptCid: line.promptCid,
    space: spaceOfPost(line.promptUri),
    audioBlob: input.audio,
    actingDid: input.did,
    spaceAuthor: "actor",
  });
}

/** Secrets told in this campaign, newest first: all of them for the DM, only their own for a player. */
export async function listSecrets(svc: CoreServices, input: { campaignId: string; reader: Reader }): Promise<PromptAnswer[]> {
  const { campaignId, reader } = input;
  const tellers = (await partyOf(svc, campaignId)).filter((m) => reader.isDm || m.player === reader.did);
  const kept = (await keptReplies(svc, { campaignId, open: false, from: tellers.map((m) => m.player) })).flatMap((r) => {
    const teller = tellers.find((m) => m.player === r.author);
    return teller ? [toAnswer(teller.id, r)] : [];
  });
  const told = await Promise.all(
    tellers.map(async (member) => {
      const line = await svc.store.getWhisper(campaignId, member.player);
      if (!line) return [];
      const replies = await svc.antiphony.listReplies(line.promptUri);
      return replies.filter((r) => (r.authorDid ?? r.author) === member.player).map((r) => toAnswer(member.id, r));
    }),
  );
  return [...kept, ...told.flat()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
