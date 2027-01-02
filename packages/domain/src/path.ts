import { LANDS, type LandId } from "./lands.js";

/**
 * The path: where the party is whenever no place is open (docs/play.md). The
 * characters talk, to everyone or to one of them, and anyone can reply.
 */

/** What a post of its own on the path is "under": not a post itself, so nothing can reply to it. */
export const PATH_POST = "path";

/** This long without a word on the path, and someone's offered something to talk about. */
export const PATH_QUIET_MS = 6 * 60 * 60 * 1000;
/** On a group's road it's sooner: there's no DM to ask them anything. */
export const ROAD_QUIET_MS = 3 * 60 * 60 * 1000;
/** This long without a word there, and what was said counts once somebody speaks again. */
export const ROAD_STRETCH_MS = 24 * 60 * 60 * 1000;

/** Something to talk about when it's gone quiet, in this land. The same one until `turn` changes, so it doesn't flicker as people look again. */
export function pathStarter(land: LandId, { name, place, turn }: { name?: string | undefined; place?: string | undefined; turn: number }): string {
  const known = (line: string) => (name !== undefined || !line.includes("{name}")) && (place !== undefined || !line.includes("{place}"));
  // Who hasn't spoken is the best thing to talk about.
  const about = LANDS[land].starters.filter((line) => known(line) && line.includes("{name}") === (name !== undefined));
  return about[turn % about.length]!.replace("{name}", name ?? "").replace("{place}", place ?? "");
}
