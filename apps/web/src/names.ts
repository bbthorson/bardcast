import type { CampaignDetail } from "@bardcast/domain";

type Member = Pick<CampaignDetail["party"][number], "profile" | "handle">;

const withoutCharacter = (m: Member | undefined) => (m?.handle ? `@${m.handle}` : "a new player");

/** What to call someone in a campaign: their character, or who they are until they bring one. Never an account ID. */
export const memberName = (m: Member | undefined): string => m?.profile?.displayName || withoutCharacter(m);

/** The same, short enough for a sentence: "Wren", not "Wren Ashdown". */
export const memberShortName = (m: Member | undefined): string => m?.profile?.displayName?.split(" ")[0] || withoutCharacter(m);

/** "1 chapter", "3 chapters". */
export const countOf = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
