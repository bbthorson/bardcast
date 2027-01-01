import type { Prompt } from "./campaign.js";
import { rkeyOfRecordUri } from "./space-uri.js";

/** A campaign's page, opened at one question, one told chapter, or one post in its chat. */
export function campaignPath(campaignId: string, at: { question?: string; episode?: number; post?: string } = {}): string {
  const query = at.question ? `?question=${encodeURIComponent(at.question)}` : at.episode ? `?episode=${at.episode}` : at.post ? `?post=${encodeURIComponent(at.post)}` : "";
  return `/campaigns/${encodeURIComponent(campaignId)}${query}`;
}

/** The page of a group of friends, and what they play. */
export const groupPath = (chatId: string): string => `/groups/${encodeURIComponent(chatId)}`;

/** What a link calls a question: short, and it says nothing about who was asked. Empty if it has no recording to answer yet. */
export function questionKey(prompt: Pick<Prompt, "antiphonyPromptUri">): string {
  return prompt.antiphonyPromptUri ? rkeyOfRecordUri(prompt.antiphonyPromptUri) : "";
}

/** A message for the players' own group chat: words, and the path of the link that goes with them. */
export interface GroupMessage {
  text: string;
  path: string;
}

/** Only a question the whole party already knows about: a private one mustn't reach the chat by a stray tap. */
export function questionMessage(campaignId: string, campaignTitle: string, prompt: Prompt): GroupMessage | null {
  const question = questionKey(prompt);
  if (!question || (prompt.audience.length > 0 && prompt.heardBy !== "party")) return null;
  return { text: `${campaignTitle}: “${prompt.title}” Answer out loud here:`, path: campaignPath(campaignId, { question }) };
}

export function episodeMessage(campaignId: string, campaignTitle: string, chapter: { index: number; title: string }): GroupMessage {
  return { text: `A new episode of ${campaignTitle} is out: “${chapter.title}”`, path: campaignPath(campaignId, { episode: chapter.index }) };
}
