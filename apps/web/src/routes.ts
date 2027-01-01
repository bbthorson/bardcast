import { campaignPath, groupPath, type OpenerId } from "@bardcast/domain";

const seg = encodeURIComponent;

/** Every address in the app. A screen links to one with `href`, so it never needs to be handed a way to get there. */
export const path = {
  /** The Lantern, once you're signed in. */
  home: "/",
  /** The DM console, for a campaign or whichever comes first. */
  dm: (campaignId?: string) => (campaignId ? `/dm?campaign=${seg(campaignId)}` : "/dm"),
  you: "/you",
  /** At the bar: everyone you've made. */
  characters: "/characters",
  /** Out the door: every campaign you're in. */
  campaigns: "/campaigns",
  create: "/campaigns/new",
  /** Starting one in a group they're in. */
  createIn: (chatId: string) => `/campaigns/new?group=${seg(chatId)}`,
  /** A group of friends and what they play. Everywhere but on screen it's a chat (docs/chats.md). */
  group: groupPath,
  join: "/join",
  /** Somebody new, before they've signed in: the first question. `asked` is which, for someone who has just heard it. */
  mist: ({ invite, asked }: { invite?: string | undefined; asked?: OpenerId } = {}) =>
    invite ? `/mist?invite=${seg(invite)}` : asked ? `/mist?asked=${asked}` : "/mist",
  joinWith: (code: string) => `/join?code=${seg(code)}`,
  voice: "/voice",
  /** Public: what lives in your account vs the campaign's space. Reachable signed in or out. */
  data: "/your-data",
  campaign: (id: string, episode?: number) => campaignPath(id, episode ? { episode } : {}),
  character: (campaignId: string, id: string) => `/campaigns/${seg(campaignId)}/characters/${seg(id)}`,
  /** Session zero for one character, made or being made. */
  creation: (id: string, invite?: string) => `/characters/${seg(id)}${invite ? `?invite=${seg(invite)}` : ""}`,
} as const;

/** Where an address leads. */
export type Place =
  | { at: "home" | "dm" | "you" | "characters" | "campaigns" | "create" | "join" | "mist" | "voice" | "data" }
  | { at: "campaign"; campaignId: string }
  | { at: "group"; chatId: string }
  | { at: "character"; campaignId: string; characterId: string }
  | { at: "creation"; creationId: string };

const FIXED: Record<string, Exclude<Place["at"], "campaign" | "group" | "character" | "creation">> = {
  "/dm": "dm",
  [path.you]: "you",
  [path.characters]: "characters",
  [path.campaigns]: "campaigns",
  [path.create]: "create",
  [path.join]: "join",
  "/mist": "mist",
  [path.voice]: "voice",
  [path.data]: "data",
};

// Segments are URI-encoded: a character joined by invite is keyed by its player's DID (did:plc:…).
function decoded(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Reads a pathname. Anything it doesn't know is home. */
export function placeOf(pathname: string): Place {
  const fixed = FIXED[pathname];
  if (fixed) return { at: fixed };
  const character = /^\/campaigns\/([^/]+)\/characters\/([^/]+)$/.exec(pathname);
  if (character) return { at: "character", campaignId: decoded(character[1]!), characterId: decoded(character[2]!) };
  const campaign = /^\/campaigns\/([^/]+)$/.exec(pathname);
  if (campaign) return { at: "campaign", campaignId: decoded(campaign[1]!) };
  const group = /^\/groups\/([^/]+)$/.exec(pathname);
  if (group) return { at: "group", chatId: decoded(group[1]!) };
  const creation = /^\/characters\/([^/]+)$/.exec(pathname);
  if (creation) return { at: "creation", creationId: decoded(creation[1]!) };
  return { at: "home" };
}
