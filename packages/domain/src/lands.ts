/**
 * Lands: the chat looks like where the party is (docs/lands.md). What a land
 * says is here; its colours are in @bardcast/brand, and its drawings in the app.
 */
interface LandWords {
  /**
   * Something to talk about when it's gone quiet on the path. `{name}` is somebody who hasn't spoken while others
   * have, and `{place}` is where the party was last. To add one, add a line; one that names what isn't known is skipped.
   * Each land needs at least one that names nobody, and one with only a `{name}`.
   */
  starters: readonly string[];
  /** Somebody new has sat down. `{name}` is them, or everyone who came in together. */
  arrival: string;
}

export const LANDS = {
  forest: {
    arrival: "{name} came in out of the rain.",
    starters: [
      "{name} hasn't said a word since {place}.",
      "{name} has been walking a little way off from the others.",
      "{name} keeps looking back the way you came.",
      "Nobody's said what they made of {place}.",
      "It's a long road, and nobody's said why they're on it.",
      "The light's going. Someone ought to say something.",
      "There's a smell of rain, and a lot of walking left.",
      "Someone's humming, and it isn't clear who.",
    ],
  },
} as const satisfies Record<string, LandWords>;

export type LandId = keyof typeof LANDS;

/** Where every campaign is, until the party can move (docs/lands.md, step 3). Bardcast's own pages are in it too. */
export const FIRST_LAND: LandId = "forest";
