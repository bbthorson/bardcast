import { inSpaceOf, parseSpaceUri, spaceOfRecordUri, SpaceTypes, type StrongRef } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { PlayerRepoError } from "../ports/player-repo.js";
import type { PlayerSpace, SpaceRecording } from "../ports/player-space.js";
import { reportFailure } from "./failures.js";

/**
 * Recordings kept in the player's own account, in a private space of theirs
 * (docs/spaces-beta-readiness.md) or one of a campaign's (campaign-space.ts). Antiphony has a working copy of each, so
 * whatever is deleted has to go from both.
 */

/** Only the player can put it right, by signing in again. */
export const needsSignIn = (err: unknown): boolean => err instanceof PlayerRepoError && err.code !== "upstream";

/**
 * Save a recording in the player's own account and have Antiphony transcribe
 * it. Undefined if that isn't possible, or didn't work: the caller then keeps
 * it with Antiphony, so nobody's stuck because of their provider.
 */
export async function keepInAccount(svc: CoreServices, input: { did: string; audio: Blob; title: string; text?: string }): Promise<string | undefined> {
  return saveInAccount(svc, input, { pass: (space) => svc.ownSpace!.account.pass({ did: input.did, space }) });
}

/** The same, for any space: `pass` lets Antiphony in, and `keep` notes where the recording went. */
export async function saveInAccount(
  svc: CoreServices,
  input: Parameters<PlayerSpace["save"]>[0] & { audio: Blob },
  how: { pass: (space: string) => Promise<string>; keep?: (saved: StrongRef) => Promise<void> },
): Promise<string | undefined> {
  if (!svc.ownSpace) return undefined;
  const { account, antiphony } = svc.ownSpace;
  let uri: string | undefined;
  try {
    const saved = await account.save(input);
    if (!saved) return undefined;
    uri = saved.uri;
    await antiphony.take({ ...saved, pass: await how.pass(spaceOfRecordUri(uri)!) });
    await how.keep?.(saved);
    return uri;
  } catch (err) {
    // Signed out, or they took the permission back: nothing's broken.
    if (!needsSignIn(err)) await reportFailure(svc, "recording", input.did, err);
    // Not in two places: it's about to be kept with Antiphony instead.
    if (uri) await removeBoth(svc, input.did, uri).catch((again: unknown) => reportFailure(svc, "recording", input.did, again));
    return undefined;
  }
}

/** What Antiphony has of a recording in the player's account: null if it's gone, or was never one of those. */
export async function readFromAccount(svc: CoreServices, uri: string): Promise<SpaceRecording | null> {
  return (await svc.ownSpace?.antiphony.read(uri)) ?? null;
}

/** Delete these from the player's own space and from Antiphony. Those kept anywhere else are left alone. */
export async function removeFromAccount(svc: CoreServices, did: string, uris: string[]): Promise<void> {
  await Promise.all(uris.filter((uri) => inSpaceOf(uri, did)).map((uri) => removeBoth(svc, did, uri)));
}

async function removeBoth(svc: CoreServices, did: string, uri: string): Promise<void> {
  if (!svc.ownSpace) throw new Error("no way to reach players' own accounts here");
  await svc.ownSpace.account.remove({ did, uri });
  await svc.ownSpace.antiphony.forget(uri);
}

/** Enough to get round everyone, without one run doing too much. */
const SPACES_AT_ONCE = 25;

/**
 * Have Antiphony look again at players' and campaigns' spaces, so a recording
 * someone deletes from their own account goes from its copy too. It can look in
 * one of a campaign's whenever it likes, on Bardcast's own pass. For a player's own it
 * needs one from their sign-in, so if they've signed out it waits until they're back.
 * Runs hourly (worker.ts); Antiphony wants to see a recording gone twice, an hour apart.
 */
export async function recheckSpaces(svc: CoreServices): Promise<void> {
  if (!svc.ownSpace) return;
  const { account, antiphony } = svc.ownSpace;
  const spaces = (await antiphony.spaces()).sort(() => Math.random() - 0.5).slice(0, SPACES_AT_ONCE);
  for (const space of spaces) {
    const { authority: did, type } = parseSpaceUri(space)!;
    try {
      const pass = type === SpaceTypes.player ? await account.pass({ did, space }) : await svc.campaignSpaces?.pass(space);
      if (pass) await antiphony.recheck({ space, pass });
    } catch (err) {
      if (!needsSignIn(err)) await reportFailure(svc, "recording", did, err);
    }
  }
}
