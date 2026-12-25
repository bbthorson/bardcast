/**
 * The path: where the party is whenever no place is open (docs/play.md). The
 * characters talk, to everyone or to one of them, and anyone can reply.
 */

/** What a post of its own on the path is "under": not a post itself, so nothing can reply to it. */
export const PATH_POST = "path";

/** This long without a word on the path, and someone's offered something to talk about. */
export const PATH_QUIET_MS = 6 * 60 * 60 * 1000;

/**
 * Something to talk about when it's gone quiet, as plain data. `{name}` is
 * somebody who hasn't spoken while others have, and `{place}` is where the
 * party was last. To add one, add a line; one that names what isn't known is skipped.
 */
export const PATH_STARTERS: readonly string[] = [
  "{name} hasn't said a word since {place}.",
  "{name} has been walking a little way off from the others.",
  "{name} keeps looking back the way you came.",
  "Nobody's said what they made of {place}.",
  "It's a long road, and nobody's said why they're on it.",
  "The light's going. Someone ought to say something.",
  "There's a smell of rain, and a lot of walking left.",
  "Someone's humming, and it isn't clear who.",
];

/** One of them that fits. The same one until `turn` changes, so it doesn't flicker as people look again. */
export function pathStarter({ name, place, turn }: { name?: string | undefined; place?: string | undefined; turn: number }): string {
  const known = (line: string) => (name !== undefined || !line.includes("{name}")) && (place !== undefined || !line.includes("{place}"));
  // Who hasn't spoken is the best thing to talk about.
  const about = PATH_STARTERS.filter((line) => known(line) && line.includes("{name}") === (name !== undefined));
  return about[turn % about.length]!.replace("{name}", name ?? "").replace("{place}", place ?? "");
}
