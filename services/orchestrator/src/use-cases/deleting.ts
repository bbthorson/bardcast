import { goneForGoodAt, MAX_RUNNING, type Campaign, type Chapter, type DeletedCampaignDetail, type DeletingPreview } from "@bardcast/domain";
import type { CoreServices, DeletedCampaign } from "../ports/index.js";
import { accessChanged } from "./access-changes.js";
import { changeCampaign } from "./campaign.js";
import { chatFor, chatRole, inChat, runningIn } from "./chats.js";
import { reportFailure } from "./failures.js";
import { forgetRecordings } from "./forgetting.js";
import { leaveCampaign } from "./leaving.js";
import { questionsInAccount } from "./private-questions.js";
import { deleteFromAccount, saidBy } from "./said.js";
import { letGo } from "./talk.js";

/**
 * Deleting a campaign (docs/deleting-a-campaign.md). It's hidden from everyone at
 * once: the store doesn't find it, so its pages, its invites and its chapters
 * are gone too. Nothing is lost yet, and its DM can bring it back. Until it goes
 * for good, whoever was in it can download the chapters, and have what they saved in
 * their own account deleted: afterwards nobody would know which recordings those
 * were. The caller has checked who's asking. After that it's `deleteForGood`'s.
 */
export async function deleteCampaign(svc: CoreServices, campaignId: string, campaign: Campaign): Promise<void> {
  const deletedAt = svc.clock().toISOString();
  await svc.store.markCampaignDeleted(campaignId, deletedAt);
  await accessChanged(svc, campaignId);
  await tellParty(svc, campaignId, campaign, { about: "deleted", until: goneForGoodAt(deletedAt) });
}

/**
 * Bring one back as it was. Without whoever has left its chat since, and ended if
 * there isn't room for another one running, or its DM has left.
 */
export async function restoreCampaign(svc: CoreServices, campaignId: string, campaign: Campaign): Promise<void> {
  const chatId = await chatFor(svc, campaignId, campaign);
  const inIt = new Set((await svc.store.getChat(chatId))?.members.map((m) => m.did));
  for (const did of playersOf(campaign)) if (did !== campaign.dm && !inIt.has(did)) await leaveCampaign(svc, { campaignId, did: did as `did:${string}`, by: "player" });
  await inChat(svc, chatId, async () => {
    const chat = await svc.store.getChat(chatId);
    if (!chat || !chatRole(chat, campaign.dm) || (await runningIn(svc, chat)).length >= MAX_RUNNING) {
      await changeCampaign(svc, campaignId, (now) => ({ ...now, endedAt: now.endedAt ?? svc.clock().toISOString() }));
    }
    await svc.store.unmarkCampaignDeleted(campaignId);
  });
  await accessChanged(svc, campaignId);
  await tellParty(svc, campaignId, (await svc.store.getCampaign(campaignId)) ?? campaign, { about: "restored" });
}

/** Its time is up: nobody can bring it back or save anything from it any more. */
export const isGoneForGood = (svc: CoreServices, { deletedAt }: DeletedCampaign): boolean => goneForGoodAt(deletedAt) <= svc.clock().toISOString();

const playersOf = (campaign: Campaign) => campaign.party.map((uri) => uri.slice("at://".length));

/** What goes with it, to tell the DM before they delete it. */
export async function previewDeleting(svc: CoreServices, campaignId: string, campaign: Campaign): Promise<DeletingPreview> {
  const [chapters, said] = await Promise.all([svc.store.listChapters(campaignId), saidBy(svc, { campaignId, campaign, dids: [...new Set([campaign.dm, ...playersOf(campaign)])] })]);
  return { chapters: chapters.filter(told).length, recordings: said.inAccount.length + said.onlyHere.length, onlyHere: said.onlyHere.length, ...(said.unsure ? { unsure: true } : {}) };
}

const told = (ch: Chapter) => ch.status === "ready" && Boolean(ch.audioRef);

/** The chapters this person could already hear: a draft is the DM's alone. */
export async function chaptersToSave(svc: CoreServices, { id, campaign }: DeletedCampaign, did: string): Promise<Chapter[]> {
  return (await svc.store.listChapters(id)).filter((ch) => told(ch) && (campaign.dm === did || ch.visibility !== "dm_draft"));
}

/** What somebody who was in it can still do about a deleted campaign. */
export async function deletedDetail(svc: CoreServices, gone: DeletedCampaign, did: string): Promise<DeletedCampaignDetail> {
  const { id, campaign, deletedAt } = gone;
  const isDm = campaign.dm === did;
  const [chapters, said, questions] = await Promise.all([
    chaptersToSave(svc, gone, did),
    saidBy(svc, { campaignId: id, campaign, dids: [did] }),
    isDm && !gone.questionsGone ? questionsInAccount(svc, id, did) : [],
  ]);
  return {
    id,
    title: campaign.title,
    goneAt: goneForGoodAt(deletedAt),
    isDm,
    chapters: chapters.map((ch) => ({ id: `chapter.${id}.${ch.index}`, index: ch.index, title: ch.title })),
    mine: { inAccount: said.inAccount.length, onlyHere: said.onlyHere.length, ...(said.unsure ? { unsure: true } : {}) },
    questions: questions.length,
  };
}

/**
 * Delete what this person saved in their own account: their recordings, and the
 * DM's questions. At once, and for good: if the campaign is brought back, they're
 * gone from it too. What only Antiphony has goes with the campaign.
 */
export async function deleteMine(svc: CoreServices, gone: DeletedCampaign, did: string): Promise<void> {
  const { id, campaign } = gone;
  const isDm = campaign.dm === did;
  const [kept, questions] = await Promise.all([svc.store.listKeptBy(id, did), isDm && !gone.questionsGone ? questionsInAccount(svc, id, did) : []]);
  const uris = kept.map((k) => k.uri);
  // Our list of them goes last, so if this stops partway they can ask again.
  await deleteFromAccount(svc, did, [...uris, ...questions]);
  if (isDm) await svc.store.markQuestionsGone(id);
  await forgetRecordings(svc, uris.map((uri) => ({ uri, onlyCopy: false })));
  const mine = new Set(uris);
  for (const note of await svc.store.listTalk(id)) if (mine.has(note.uri) && !note.gone) await letGo(svc, id, note);
  for (const uri of uris) await svc.store.deleteKeptAnswer(uri);
}

/** It's done, whether or not anyone's phone rings. */
async function tellParty(svc: CoreServices, campaignId: string, campaign: Campaign, what: { about: "deleted"; until: string } | { about: "restored" }): Promise<void> {
  try {
    await svc.engagement.notify({
      ...what,
      // The same for both, so being brought back replaces being deleted.
      ref: `deleted.${campaignId}`,
      campaignTitle: campaign.title,
      url: "/campaigns",
      audience: playersOf(campaign).filter((did) => did !== campaign.dm) as `did:${string}`[],
    });
  } catch (err) {
    await reportFailure(svc, "alerts", campaignId, err);
  }
}
