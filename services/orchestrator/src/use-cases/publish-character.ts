import { Collections, parseRepoRecordUri, type AccountCopy, type Publication, type StrongRef } from "@bardcast/domain";
import { PlayerRepoError, type CoreServices } from "../ports/index.js";
import { reportFailure } from "./failures.js";
import { currentSheet } from "./sheets.js";

/**
 * Putting a character in its player's own account: every version of the sheet,
 * then the profile that points at the current one. The Store stays the source
 * of truth and these are copies of it, so nothing here can lose a character.
 *
 * Records there are public, so nothing is sent until the player has agreed
 * (`agreeToPublish`). After that whatever changes follows by itself: straight
 * away where it can, and otherwise on the schedule in worker.ts.
 */

const FIRST_RETRY_MS = 15 * 60 * 1000;
const LAST_RETRY_MS = 24 * 60 * 60 * 1000;
/** A handful each time: the schedule comes round again. */
const DUE_AT_ONCE = 20;

/** The record key a URI has in this player's own account, or null if it isn't one there. */
function ownKey(uri: string, player: string, collection: string): string | null {
  const at = parseRepoRecordUri(uri);
  return at?.repo === player && at.collection === collection ? at.rkey : null;
}

/** Where the profile goes, or null for a character that can't be in an account (a sample one, or one with no sheet). */
async function profileKey(svc: CoreServices, characterId: string, player: string | undefined): Promise<string | null> {
  if (!player) return null;
  const current = await currentSheet(svc, characterId);
  if (!current || !ownKey(current.ref.uri, player, Collections.characterSheet)) return null;
  return ownKey(current.sheet.character, player, Collections.characterProfile);
}

/** Where a character stands with its player's account, or undefined if it can't be put there. */
export async function accountCopyOf(svc: CoreServices, characterId: string): Promise<AccountCopy | undefined> {
  if (!svc.playerRepo) return undefined;
  const publication = await svc.store.getPublication(characterId);
  if (publication) return ({ pending: "saving", done: "saved", sign_in: "sign_in" } as const)[publication.state];
  const profile = await svc.store.getCharacter(characterId);
  return (await profileKey(svc, characterId, profile?.player)) ? "ask" : undefined;
}

/** The player said yes to this character being public in their account. False if it isn't theirs to put there. */
export async function agreeToPublish(svc: CoreServices, input: { characterId: string; did: string }): Promise<boolean> {
  if (!svc.playerRepo) return false;
  const profile = await svc.store.getCharacter(input.characterId);
  if (profile?.player !== input.did || !(await profileKey(svc, input.characterId, input.did))) return false;
  if (await svc.store.getPublication(input.characterId)) return true;
  const now = svc.clock();
  await svc.store.putPublication(input.characterId, {
    player: input.did,
    agreedAt: now.toISOString(),
    state: "pending",
    sheets: [],
    tries: 0,
    // Whoever agreed tries it now. This is for when that doesn't finish.
    retryAt: new Date(now.getTime() + FIRST_RETRY_MS).toISOString(),
  });
  return true;
}

/**
 * Send whatever isn't in the player's account yet. Safe to repeat, and never
 * throws: what couldn't be sent is tried again later.
 */
export async function publishCharacter(svc: CoreServices, characterId: string): Promise<void> {
  let publication: Publication | null = null;
  try {
    publication = await svc.store.getPublication(characterId);
    if (!svc.playerRepo || !publication || publication.state === "done") return;
    const { player } = publication;
    const profile = await svc.store.getCharacter(characterId);
    const rkey = await profileKey(svc, characterId, player);
    if (!profile || !rkey) throw new Error("it no longer has a sheet that can go in an account");

    for (const { ref, sheet } of await svc.store.listSheetVersions(characterId)) {
      const key = ownKey(ref.uri, player, Collections.characterSheet);
      if (!key || publication.sheets.includes(ref.uri)) continue;
      const written = await svc.playerRepo.putRecord({ did: player, collection: Collections.characterSheet, rkey: key, record: asRecord(Collections.characterSheet, sheet) });
      publication = { ...publication, sheets: [...publication.sheets, ref.uri] };
      await noteMismatch(svc, characterId, ref, written);
    }
    // Last, so what it points at is already there.
    await svc.playerRepo.putRecord({ did: player, collection: Collections.characterProfile, rkey, record: asRecord(Collections.characterProfile, profile) });

    // A version written meanwhile still has to go.
    const latest = (await svc.store.getCharacter(characterId))?.sheet?.uri;
    await svc.store.putPublication(characterId, { ...publication, state: latest === profile.sheet?.uri ? "done" : "pending", tries: 0, retryAt: svc.clock().toISOString() });
  } catch (err) {
    const signIn = err instanceof PlayerRepoError && err.code !== "upstream";
    // Somebody being signed out isn't something for whoever runs Bardcast to fix.
    if (!signIn) await reportFailure(svc, "publishing", characterId, err);
    if (!publication) return;
    const wait = Math.min(LAST_RETRY_MS, FIRST_RETRY_MS * 2 ** Math.min(publication.tries, 10));
    await svc.store
      .putPublication(characterId, { ...publication, state: signIn ? "sign_in" : "pending", tries: publication.tries + 1, retryAt: new Date(svc.clock().getTime() + wait).toISOString() })
      .catch((inner: unknown) => console.error(`[publish] couldn't note where ${characterId} got to:`, inner));
  }
}

/** Try again for every character due another go. Runs on a schedule (worker.ts). */
export async function publishDueCharacters(svc: CoreServices): Promise<void> {
  if (!svc.playerRepo) return;
  for (const id of await svc.store.listDuePublications(svc.clock().toISOString(), DUE_AT_ONCE)) await publishCharacter(svc, id);
}

/** Their account let us in just now, or may: try the ones that were waiting for that. */
export async function publishAfterSignIn(svc: CoreServices, characterIds: string[]): Promise<void> {
  for (const id of characterIds) {
    if ((await svc.store.getPublication(id))?.state === "sign_in") await publishCharacter(svc, id);
  }
}

const asRecord = (collection: string, value: object): Record<string, unknown> => ({ $type: collection, ...(JSON.parse(JSON.stringify(value)) as object) });

/** Seats point at a version by its CID, so the copy in the account has to be the same to the byte. */
async function noteMismatch(svc: CoreServices, characterId: string, ref: StrongRef, written: StrongRef): Promise<void> {
  if (written.uri === ref.uri && written.cid === ref.cid) return;
  await reportFailure(svc, "publishing", characterId, new Error(`sheet version ${ref.uri} has a different URI or CID in the account`));
}
