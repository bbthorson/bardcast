import type { CreationView } from "./creations.js";

/**
 * Where the smoke clears after signing in (docs/brand.md, "Home"). A link
 * someone followed always wins, and is settled before any of this: the sign-in
 * brings them back to that page.
 */
export type Arrival =
  | { to: "creation"; id: string }
  | { to: "campaign"; id: string }
  /** Nobody we know: make a character. */
  | { to: "new-character" }
  | { to: "home" };

/** A half-made character older than this no longer jumps the queue ahead of a campaign. */
const FRESH_MS = 14 * 24 * 60 * 60 * 1000;

export function arrivalFor({
  creations,
  campaignIds,
  lastCampaign,
  now,
}: {
  creations: CreationView[];
  campaignIds: string[];
  /** The last one opened on this device. */
  lastCampaign: string | null;
  now: number;
}): Arrival {
  const unfinished = creations
    .filter((c) => c.creation.status !== "confirmed")
    .sort((a, b) => b.creation.updatedAt.localeCompare(a.creation.updatedAt));

  const underway = unfinished.find((c) => c.creation.turns.some((t) => t.reply) && now - Date.parse(c.creation.updatedAt) < FRESH_MS);
  if (underway) return { to: "creation", id: underway.id };

  const campaign = campaignIds.find((id) => id === lastCampaign) ?? campaignIds[0];
  if (campaign) return { to: "campaign", id: campaign };

  if (unfinished[0]) return { to: "creation", id: unfinished[0].id };
  // Someone with a finished character and no campaign has a choice to make, and home lays it out.
  return creations.length === 0 ? { to: "new-character" } : { to: "home" };
}

const KEY = "bardcast.web.last-campaign";

/** Kept with the DID, so someone else signing in on this device doesn't get it. */
export function rememberCampaign(did: string, id: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ did, id }));
  } catch {
    /* private mode: the newest campaign will do */
  }
}

export function lastCampaignOf(did: string): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { did?: string; id?: string } | null;
    return saved?.did === did ? (saved.id ?? null) : null;
  } catch {
    return null;
  }
}
