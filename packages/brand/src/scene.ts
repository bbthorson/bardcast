/**
 * The paint box for illustrations: the hearth fire, the voices' smoke, places
 * (`placeScene`) and each land (`forestScene`). See docs/brand.md,
 * "Home" and "Places". These are illustration colours, not UI tokens: nothing
 * else on a screen should reach for them.
 */

export const scene = {
  /** Flame layers, outermost first. */
  flame: ["oklch(0.5 0.16 32)", "oklch(0.66 0.17 48)", "oklch(0.86 0.11 85)"],
  ember: "#F2D9A0",
  logs: ["#3B2A1D", "#4A3424"],
  /** The DM's smoke is bone; each player's is their voice hue, a little brighter than in the app. */
  smokeBone: "#CFC4AA",
  smoke: (hue: number) => `oklch(0.68 0.13 ${hue})`,
  /** The smoke you sign in through: what's behind it, and its uncoloured banks. */
  smokeVeil: "#4B544D",
  smokeBanks: ["#8E958B", "#6B756D"],
} as const;

/** What places are painted in: the tavern, the camp and whatever comes after (docs/brand.md, "Places"). */
export const placeScene = {
  indoor: { wall: "#1B2620", floor: "#2B231A", seam: "#1C1712", edge: "#14100C" },
  wood: { light: "#8A6238", mid: "#5A4028", dark: "#3A2A1A", post: "#3A3226" },
  stone: "#3B453F",
  soot: "#0F0D0A",
  brass: "#C9A56A",
  bone: "#D9D0BC",
  glass: "#5F7469",
  amber: "#7A5A32",
  rug: { fill: "#223329", stitch: "#4A5C53" },
  canvas: { light: "#6E6650", dark: "#4E463A" },
  /** The fire's light on the room, and the dark at its edges. */
  glow: "#C4743F",
  dusk: "#111A16",
  /** One pixel figure: what every one has in common. */
  figure: { outline: "#1E1A15", belt: "#5A4028", legs: "#5E5344", boots: "#3A3226", trim: "#D9D0BC" },
  /** The paper edge round a figure: yours, a friend's, a stranger's. */
  cutout: { me: "#EFE8D8", party: "#A2AA9E", stranger: "#3B453F" },
  /** Someone who hasn't been made yet: one flat colour. */
  ghost: { body: "#A89E8A", line: "#7C776A" },
  /** Hair, skin and shirt, dealt out in order. */
  looks: [
    { hair: "#A8502E", skin: "#DDAA86", shirt: "#8C99A3" },
    { hair: "#2C2622", skin: "#A8734E", shirt: "#5C6C8C" },
    { hair: "#C98B4A", skin: "#E7BE9A", shirt: "#6E8C5C" },
    { hair: "#4B3A2A", skin: "#D3A27E", shirt: "#6B5A44" },
    { hair: "#1E1A15", skin: "#7A4E36", shirt: "#A89E8A" },
    { hair: "#9A978F", skin: "#C99A78", shirt: "#7A4B42" },
  ],
} as const;

/**
 * The day over the home page's road (components/Daylight.tsx): midnight to
 * midnight, each colour with how far through the day it comes.
 */
export const daylight = {
  sky: [["#1B2740", 0], ["#33375A", 0.2], ["#C4743F", 0.27], ["#8FA9B5", 0.38], ["#B7CBCF", 0.5], ["#8FA9B5", 0.64], ["#C4743F", 0.77], ["#33375A", 0.86], ["#1B2740", 1]],
  moon: "#DCE3E6",
  sun: "#F2D9A0",
  /** What first light does to the woods. */
  dawn: "#C4743F",
} as const;

/** What Forest is drawn in (docs/lands.md): behind the chat, going by on the path, and outdoors in a place. */
export const forestScene = {
  ground: "#17231C",
  grass: "#2C3D33",
  trail: { edge: "#2A2C20", path: "#3A3828", stone: "#4E4A36" },
  trees: ["#22342A", "#1B2A22"],
  /** Further off, in a place: what's over the clearing and round it. */
  clearing: { sky: "#0E1714", trees: "#14201A", ground: "#1D2A22" },
} as const;
