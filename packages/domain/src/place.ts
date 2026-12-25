import { z } from "zod";
import { HeardBy, PromptIntent, type Chapter } from "./campaign.js";
import { AtUri, IsoDateTime } from "./ids.js";

/**
 * Places: where the party lingers between chapters (docs/places.md).
 *
 * A place is made from a TEMPLATE, which is plain data: a setting, the pieces
 * that furnish it, and the spots where something can happen. The apps draw any
 * template from a shared set of pieces, so a new place is a new entry in
 * `PLACE_TEMPLATES`, not a new screen.
 */

/** What's behind everything else. */
export type PlaceSetting = "indoor" | "outdoor";

/** The furniture box. Adding one here makes the web app's typecheck ask for its drawing. */
export type PieceKind = "bar" | "bench" | "board" | "book" | "door" | "doorway" | "figure" | "fireplace" | "hearth" | "log" | "rug" | "shelf" | "stairs" | "table" | "tent";

/** Where something stands: its foot, in the scene's own units (`PLACE_VIEW`). */
export interface Point {
  x: number;
  y: number;
}

export interface PlacedPiece extends Point {
  piece: PieceKind;
}

/** Somewhere in the place where a moment can happen. Its own point is where the marker floats. */
export interface PlaceSpot extends Point {
  id: string;
  /** Where a character stands once they've gone over. */
  stand: Point;
  /** For people: "At the bar". */
  label: string;
  /** For the writer: who or what is there. */
  about: string;
  /** Who hears what's said here, unless the DM changes it. Absent means the party. */
  heardBy?: "dm";
}

export interface PlaceTemplate {
  /** What to call it until the DM does. */
  name: string;
  setting: PlaceSetting;
  /** For the writer: what kind of place this is, and what happens in one. */
  about: string;
  pieces: readonly PlacedPiece[];
  spots: readonly PlaceSpot[];
  /** Where the party's own characters stand, in the order they joined. */
  standing: readonly Point[];
}

/** The size every template is laid out in. */
export const PLACE_VIEW = { width: 390, height: 400 } as const;

export const PLACE_TEMPLATES = {
  tavern: {
    name: "The Lantern",
    setting: "indoor",
    about: "A tavern where the party gathers before the story sets out. Warm, crowded, full of strangers with their own business.",
    pieces: [
      { piece: "shelf", x: 100, y: 78 },
      { piece: "door", x: 224, y: 122 },
      { piece: "fireplace", x: 322, y: 122 },
      { piece: "hearth", x: 322, y: 126 },
      { piece: "rug", x: 196, y: 330 },
      { piece: "figure", x: 86, y: 150 },
      { piece: "bar", x: 98, y: 176 },
      { piece: "figure", x: 298, y: 232 },
      { piece: "figure", x: 348, y: 232 },
      { piece: "table", x: 323, y: 256 },
      { piece: "table", x: 62, y: 300 },
      { piece: "stairs", x: 28, y: 400 },
      { piece: "figure", x: 338, y: 364 },
      { piece: "bench", x: 338, y: 380 },
    ],
    spots: [
      { id: "bar", label: "At the bar", about: "the innkeeper, who hears everything and gives away little", x: 86, y: 66, stand: { x: 110, y: 204 } },
      { id: "game", label: "The table by the fire", about: "strangers at a table by the fire, with a game going and money on it", x: 323, y: 148, stand: { x: 270, y: 270 } },
      { id: "corner", label: "The corner bench", about: "someone sitting alone who knows more about the party than they should", x: 338, y: 280, stand: { x: 282, y: 382 }, heardBy: "dm" },
      { id: "table", label: "The empty table", about: "a quiet table where people end up talking about themselves", x: 62, y: 256, stand: { x: 114, y: 310 } },
      { id: "stairs", label: "On the stairs", about: "something left on the stairs, or someone on their way up or down", x: 28, y: 330, stand: { x: 76, y: 376 } },
      { id: "door", label: "By the door", about: "the door out: whoever just came in, or whatever is waiting on the road", x: 224, y: 40, stand: { x: 224, y: 152 } },
    ],
    standing: [
      { x: 196, y: 300 },
      { x: 146, y: 286 },
      { x: 246, y: 268 },
      { x: 150, y: 346 },
      { x: 238, y: 350 },
      { x: 196, y: 232 },
      { x: 110, y: 372 },
      { x: 280, y: 326 },
    ],
  },
  camp: {
    name: "Camp",
    setting: "outdoor",
    about: "The party's camp, wherever the last chapter left them. Dark beyond the firelight, tired, and honest in the way people are at night.",
    pieces: [
      { piece: "tent", x: 84, y: 156 },
      { piece: "tent", x: 316, y: 146 },
      { piece: "hearth", x: 196, y: 236 },
      { piece: "log", x: 92, y: 262 },
      { piece: "log", x: 300, y: 262 },
    ],
    spots: [
      { id: "fire", label: "By the fire", about: "around the fire, where someone always asks the question nobody asked in daylight", x: 196, y: 128, stand: { x: 242, y: 250 } },
      { id: "tents", label: "By the tents", about: "packs, bedrolls, and what people carry without mentioning it", x: 84, y: 48, stand: { x: 84, y: 190 } },
      { id: "dark", label: "Past the firelight", about: "something or someone just out of the light, there for one of them", x: 348, y: 40, stand: { x: 330, y: 190 }, heardBy: "dm" },
      { id: "watch", label: "On watch", about: "a long watch alone, with nothing to do but think", x: 350, y: 330, stand: { x: 350, y: 384 } },
      { id: "road", label: "Down the road", about: "the road they came by, and whatever may be following", x: 40, y: 346, stand: { x: 56, y: 396 } },
    ],
    standing: [
      { x: 148, y: 296 },
      { x: 246, y: 296 },
      { x: 196, y: 330 },
      { x: 104, y: 330 },
      { x: 292, y: 330 },
      { x: 148, y: 366 },
      { x: 246, y: 366 },
      { x: 196, y: 386 },
    ],
  },
} as const satisfies Record<string, PlaceTemplate>;

export type PlaceTemplateId = keyof typeof PLACE_TEMPLATES;
export const PlaceTemplateId = z.enum(Object.keys(PLACE_TEMPLATES) as [PlaceTemplateId, ...PlaceTemplateId[]]);

export const placeTemplate = (id: PlaceTemplateId): PlaceTemplate => PLACE_TEMPLATES[id];

/** The most moments one place holds. Each one in play is a lookup of who has answered it. */
export const MAX_MOMENTS = 12;

/**
 * One thing to do in a place. Until the DM opens the place it exists only here,
 * where players can't see it; opening publishes it as a `Prompt`.
 */
export const Moment = z.object({
  id: z.string().min(1).max(64),
  /** A spot id from the place's template. */
  spot: z.string().min(1).max(40),
  /** The question. Becomes the prompt's title. */
  title: z.string().min(1).max(300),
  scene: z.string().max(3000).optional(),
  /** Character ids it's for (a player's DID before they've brought one). Empty means everyone. */
  audience: z.array(z.string().min(1).max(256)).max(32).default([]),
  heardBy: HeardBy.default("party"),
  intent: PromptIntent.default("story"),
  status: z.enum(["draft", "kept"]),
  /** Set once players can see it. It can't change after that. */
  promptUri: AtUri.optional(),
});
export type Moment = z.infer<typeof Moment>;

/** App state, never projected to a record. */
export const Place = z.object({
  campaign: AtUri,
  /** Order in the campaign, from 0. */
  index: z.number().int().min(0),
  template: PlaceTemplateId,
  name: z.string().min(1).max(80),
  /** What the DM wants from it, in their words. Only the DM sees it. */
  aim: z.string().max(500).optional(),
  moments: z.array(Moment).max(MAX_MOMENTS).default([]),
  /** When the DM first opened it. Absent while it's being prepared. */
  openedAt: IsoDateTime.optional(),
  createdAt: IsoDateTime,
});
export type Place = z.infer<typeof Place>;

/** What a player is told about an open place: only the moments that ask them something. */
export const PlaceForPlayer = z.object({
  template: PlaceTemplateId,
  name: z.string(),
  moments: z.array(z.object({ spot: z.string(), promptUri: z.string() })),
});
export type PlaceForPlayer = z.infer<typeof PlaceForPlayer>;

/** The party has moved on: a chapter written since the place opened has been told to them. */
export function placeIsOver(place: Pick<Place, "openedAt">, chapters: readonly Pick<Chapter, "status" | "visibility" | "createdAt">[]): boolean {
  const { openedAt } = place;
  return openedAt !== undefined && chapters.some((ch) => ch.status === "ready" && ch.visibility !== "dm_draft" && ch.createdAt > openedAt);
}

/** The party's between places (docs/play.md, "The path"): nothing's open, or they've moved on from it. Worked out, never stored. */
export function isOnPath(places: readonly Pick<Place, "openedAt">[], chapters: Parameters<typeof placeIsOver>[1]): boolean {
  const latest = places.at(-1);
  return !latest?.openedAt || placeIsOver(latest, chapters);
}

/** Who has nothing in this place meant for them in particular. */
export function withoutOwnMoment(place: Pick<Place, "moments">, party: readonly { id: string; player: string }[]): string[] {
  const named = new Set(place.moments.flatMap((m) => m.audience));
  return party.filter((p) => !named.has(p.id) && !named.has(p.player)).map((p) => p.id);
}
