import type { PromptIntent } from "@bardcast/domain";

/** What an answer is meant to tell us, in words for the DM. */
export const INTENT: Record<PromptIntent, string> = {
  story: "story",
  sheet: "character traits",
  behavior: "how they act",
  voice: "voice sample",
};
