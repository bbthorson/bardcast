/**
 * Felt & Vellum — Bardcast's brand direction (see docs/brand.md).
 *
 * The app is the game table: a dark felt ground where the party sits. Anything
 * you'd hold in your hands at the table (a character sheet, an episode, a
 * prompt card) is vellum laid on top. Every player gets a voice colour and a
 * wax seal pressed from their own recording.
 *
 * Colours are named for what they're for, not for felt or vellum, so the story
 * can go somewhere else and look like it (docs/lands.md). Their values are all in
 * theme.css, for Tailwind, which is what the app is written in. These are for
 * what's drawn in code (scenes, seals, stains).
 */

export * from "./marks.js";
export * from "./scene.js";

const named = <T extends string>(...names: T[]) =>
  Object.fromEntries(names.map((n) => [n, `var(--color-${n.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)})`])) as Record<T, string>;

/**
 * The theme's colours, for what a class can't reach: a picture, or a colour worked out as it runs. What each is for,
 * and its value, is in theme.css. They're CSS variables, so what uses one is in whatever land it's shown in.
 */
export const color = named(
  "ground", "groundRaised", "groundLine", "words", "wordsDim",
  "sheet", "sheetRaised", "sheetWords", "sheetWordsDim", "learning",
  "next", "alert", "bad", "sheetBad", "good", "stain", "sheetStain",
);

export const font = {
  /** Chapter titles, character names, prompts, drives, quotes: anything spoken in the story. */
  display: "var(--font-display)",
} as const;

/**
 * What's drawn on a surface, in whatever reads on it. A surface sets these (`surface-sheet`, in theme.css), so the
 * same words and fields work on the ground and on a sheet without being told which they're on.
 */
export const on = {
  text: `var(--bc-on-text, ${color.words})`,
  dim: `var(--bc-on-dim, ${color.wordsDim})`,
  /** Dividers, tracks and the edge of a field. */
  line: `var(--bc-on-line, ${color.groundLine})`,
  good: `var(--bc-on-good, ${color.good})`,
  bad: `var(--bc-on-bad, ${color.bad})`,
} as const;

/**
 * Shapes come from the dice. Surfaces stay near-square (6px cards, 3–4px
 * chips); buttons are the side of a d6 (bevelled ends); play keys, record keys,
 * chapter stops and thrown dice are hexagons.
 */
export const shape = {
  /** Bevelled button ends. `inset` is 16 for 56px buttons, 13 for 44px. */
  bevel: (inset: number) =>
    `polygon(${inset}px 0, calc(100% - ${inset}px) 0, 100% 50%, calc(100% - ${inset}px) 100%, ${inset}px 100%, 0 50%)`,
  /** A flat-sided hexagon for square keys and dice. */
  hex: "polygon(25% 6%, 75% 6%, 100% 50%, 75% 94%, 25% 94%, 0 50%)",
  radius: { card: 6, bubble: 18, well: 4, chip: 3 },
} as const;

/** What a seal or a die casts. The rest are classes. */
export const shadow = { mark: "var(--shadow-mark)" } as const;

/** See-through washes of the colours above. */
export const wash = {
  /** The dark over a page behind a dialog. */
  behind: "var(--color-wash-behind)",
  glint: "var(--color-wash-glint)",
} as const;

/**
 * Voice colours. Every player's hue shares one lightness and chroma so no voice
 * is louder than another; only the hue changes. On a sheet, drop to the darker
 * pair. A party can have up to eight.
 */
export const voiceHues = [35, 80, 130, 180, 220, 250, 290, 320] as const;

export const voiceColor = (hue: number, on: "ground" | "sheet" = "ground"): string => `oklch(var(--voice-${on}) ${hue})`;

/** Canonical voice lines — the tone reference for any copy an adapter emits. */
export const voice = {
  tagline: "Answer tonight. Wake up in the story.",
  cta: "Start playing",
  /** What keeping a character makes public, word for word wherever we say it. */
  savingIsPublic: "Saving a character to your Bluesky account makes who they are and this sheet public. Your recordings stay private.",
  /** The DM's way in, wherever it's offered. */
  host: "Host a campaign",
  promptNotification: (characterName: string) => `The DM has a question for ${characterName}.`,
  answerAs: (characterName: string) => `Take your turn as ${characterName}`,
  /** The button says who's talking (docs/play.md). Who hears it is above it. */
  talkAs: (characterName: string) => `Talk as ${characterName}`,
  talkAsYourself: "Talk as yourself",
} as const;
