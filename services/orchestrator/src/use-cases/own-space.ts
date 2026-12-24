import { inSpaceOf, parseSpaceUri, spaceOfRecordUri } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { PlayerRepoError } from "../ports/player-repo.js";
import type { SpaceRecording } from "../ports/player-space.js";
import { reportFailure } from "./failures.js";

/**
 * Recordings kept in a private space in the player's own account
 * (docs/spaces-beta-readiness.md). Antiphony has a working copy of each, so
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
  if (!svc.ownSpace) return undefined;
  const { account, antiphony } = svc.ownSpace;
  let uri: string | undefined;
  try {
    const saved = await account.save(input);
    if (!saved) return undefined;
    uri = saved.uri;
    await antiphony.take({ ...saved, pass: await account.pass({ did: input.did, space: spaceOfRecordUri(uri)! }) });
    return uri;
  } catch (err) {
    // Signed out, or they took the permission back: nothing's broken.
    if (!needsSignIn(err)) await reportFailure(svc, "recording", input.did, err);
    // Not in two places: it's about to be kept with Antiphony instead.
    if (uri) await removeFromAccount(svc, input.did, [uri]).catch((again: unknown) => reportFailure(svc, "recording", input.did, again));
    return undefined;
  }
}

/** What Antiphony has of a recording in the player's account: null if it's gone, or was never one of those. */
export async function readFromAccount(svc: CoreServices, uri: string): Promise<SpaceRecording | null> {
  return (await svc.ownSpace?.antiphony.read(uri)) ?? null;
}

/** Delete these from the player's account and from Antiphony. Those kept anywhere else are left alone. */
export async function removeFromAccount(svc: CoreServices, did: string, uris: string[]): Promise<void> {
  const theirs = uris.filter((uri) => inSpaceOf(uri, did));
  if (!theirs.length) return;
  if (!svc.ownSpace) throw new Error("no way to reach players' own spaces here");
  const { account, antiphony } = svc.ownSpace;
  await Promise.all(
    theirs.map(async (uri) => {
      await account.remove({ did, uri });
      await antiphony.forget(uri);
    }),
  );
}

/** Enough to get round everyone, without one run doing too much. */
const SPACES_AT_ONCE = 25;

/**
 * Have Antiphony look again at players' spaces, so a recording someone deletes
 * from their own account goes from its copy too. It can only look with a pass
 * from the player's sign-in, so one who has signed out waits until they're back.
 * Runs hourly (worker.ts); Antiphony wants to see a recording gone twice, an hour apart.
 */
export async function recheckOwnSpaces(svc: CoreServices): Promise<void> {
  if (!svc.ownSpace) return;
  const { account, antiphony } = svc.ownSpace;
  const spaces = (await antiphony.spaces()).sort(() => Math.random() - 0.5).slice(0, SPACES_AT_ONCE);
  for (const space of spaces) {
    const did = parseSpaceUri(space)!.authority;
    try {
      await antiphony.recheck({ space, pass: await account.pass({ did, space }) });
    } catch (err) {
      if (!needsSignIn(err)) await reportFailure(svc, "recording", did, err);
    }
  }
}
