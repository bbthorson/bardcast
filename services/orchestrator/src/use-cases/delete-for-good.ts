import { campaignSpace, DELETED_KEPT_DAYS, parseSpaceRecordUri, parseWhisperKey, spaceOfPost, SpaceTypes, whisperSpace, type SpaceKey } from "@bardcast/domain";
import { chapterAudioKey } from "../ports/audio-storage.js";
import type { CoreServices, DeletedCampaign } from "../ports/index.js";
import { reportFailure } from "./failures.js";
import { forgetFire } from "./fire.js";

/**
 * Antiphony takes about twenty deletes a minute from all of Bardcast, and
 * `forgetWaiting` may just have used twelve. A long campaign takes many runs.
 */
const AT_ONCE = 8;

/** So nothing anybody started just before its time was up is still going, bringing it back included. */
const GRACE_MS = 60 * 60 * 1000;

/** How many more Antiphony will take in this run. */
interface Budget {
  left: number;
}

/**
 * Delete campaigns for good once they can't be brought back any more
 * (docs/deleting-a-campaign.md). Runs every 15 minutes (worker.ts), and each run
 * carries on from whatever is left, so it can stop anywhere.
 *
 * What's deleted is what Antiphony says it still has in the campaign's spaces,
 * not only what we have a note of. Our own rows say which spaces those are, so
 * they go last and all at once. Nothing in anybody's own account is touched.
 */
export async function deleteForGood(svc: CoreServices): Promise<void> {
  const before = new Date(svc.clock().getTime() - DELETED_KEPT_DAYS * 24 * 60 * 60 * 1000 - GRACE_MS).toISOString();
  // In any order, so one that keeps failing doesn't hold up the others.
  const due = (await svc.store.listDeletedBefore(before)).sort(() => Math.random() - 0.5);
  const budget: Budget = { left: AT_ONCE };
  for (const gone of due) {
    if (budget.left <= 0) return;
    try {
      if (!(await clearOut(svc, gone, budget))) continue;
      // Its group goes with it if that's all there was left of it.
      const chatId = await svc.store.getChatOf(gone.id);
      const chat = chatId && (await svc.store.getChat(chatId));
      if (chat && chat.members.length === 0 && chat.campaigns.length === 1) await forgetFire(svc, chat);
      await svc.store.forgetCampaign(gone.id);
    } catch (err) {
      await reportFailure(svc, "deleting", gone.id, err);
    }
  }
}

/** Delete what's outside our own store. True once there's nothing left. */
async function clearOut(svc: CoreServices, { id, campaign }: DeletedCampaign, budget: Budget): Promise<boolean> {
  const chapters = await svc.store.listChapters(id);
  if (chapters.length > 0) await svc.audioStorage?.delete(chapters.map((ch) => chapterAudioKey(id, `chapter.${id}.${ch.index}`)));

  const inAccounts = [...(campaign.space ? [campaign.space] : []), ...(await svc.store.listPrivateSpaces(id)).map((p) => p.space)];
  if (!(await forgetCopies(svc, inAccounts, budget))) return false;
  if (!(await deletePosts(svc, id, campaign.dm, budget))) return false;
  // Not before the copies are gone: Antiphony looks at these spaces every hour on our pass, and couldn't any more.
  for (const space of inAccounts) await svc.spacePolicies?.delete(space);
  return true;
}

/** Antiphony's copies of what's in people's own accounts. */
async function forgetCopies(svc: CoreServices, spaces: string[], budget: Budget): Promise<boolean> {
  const antiphony = svc.ownSpace?.antiphony;
  if (!antiphony) return true;
  for (const space of spaces) {
    const copies = await antiphony.copiesIn(space);
    for (const uri of copies.slice(0, budget.left)) {
      budget.left--;
      await antiphony.forget(uri);
    }
    // A full page may not be all of them, so it's looked at again with what's left.
    if (budget.left <= 0 || (copies.length > 0 && (await antiphony.copiesIn(space)).length > 0)) return false;
  }
  return true;
}

/** What only Antiphony has: questions and chapters, every reply to them, and then the spaces they were in. */
async function deletePosts(svc: CoreServices, id: string, dm: string, budget: Budget): Promise<boolean> {
  const [keys, lines, prompts] = await Promise.all([svc.store.listSpaceKeys(id), svc.store.listWhispers(id), svc.store.listPrompts(id)]);
  // Everybody something here could have been posted as, players who've left included.
  const people = new Set([dm, ...keys.map((k) => k.did), ...lines.map((l) => l.whose).filter((whose) => whose.startsWith("did:"))]);
  const random = new Set(keys.map((k) => k.key));
  // From before everything went in a space.
  const asked = new Set(prompts.map((p) => p.antiphonyPromptUri));
  const isOurs = (uri: string) => {
    const at = parseSpaceRecordUri(uri);
    if (!at) return asked.has(uri);
    return at.type === SpaceTypes.campaign ? at.key === id : at.type === SpaceTypes.whisper && (random.has(at.key) || parseWhisperKey(at.key)?.campaignId === id);
  };
  // By what's there, not by our notes: two answers at once can each have made a copy of a question, and we kept one.
  const posts = (await Promise.all([...people].map((did) => svc.antiphony.listPrompts(did)))).flat().filter(isOurs);
  for (const uri of posts) {
    if (budget.left-- <= 0 || !(await svc.antiphony.deletePrompt(uri))) return false;
  }

  const remove = async (space: SpaceKey) => {
    if (budget.left <= 0) return false;
    // One that had gone already costs nothing, or a campaign with many would never get past them.
    if (await svc.antiphony.deleteSpace(space)) budget.left--;
    return true;
  };
  for (const { key } of keys) {
    if (!(await remove(whisperSpace(key)))) return false;
    await svc.store.deleteSpaceKey(key);
  }
  // The other lines are in the campaign's space, or in ones from before addresses were random.
  const others = new Map([campaignSpace(id), ...lines.flatMap(({ whisper }) => (parseSpaceRecordUri(whisper.promptUri) ? [spaceOfPost(whisper.promptUri)] : []))].map((space) => [`${space.type}/${space.skey}`, space]));
  for (const space of others.values()) if (!(await remove(space))) return false;
  return true;
}
