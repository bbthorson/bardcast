import { z } from "zod";

/**
 * A campaign as a group chat (docs/table-talk.md). Main posts are the game:
 * the DM's questions, what the characters answer, places and chapters. Under
 * any the whole party can see, people talk as themselves, and nothing they say
 * there is learned from or told in a chapter.
 */

/** The post that's always open, for whatever isn't about anything else. */
export const TABLE_POST = "table";

export const chapterPost = (index: number): string => `chapter.${index}`;

/** Something somebody said. Its link is signed and expires: play it, don't keep it. */
export const ChatNote = z.object({
  uri: z.string(),
  /** Whoever said it, by DID. */
  player: z.string(),
  audioUrl: z.string().optional(),
  transcript: z.string().optional(),
  createdAt: z.string(),
  /** The reply this one follows, if it answers one in particular. */
  to: z.string().optional(),
});
export type ChatNote = z.infer<typeof ChatNote>;

export const ChatPost = z.object({
  /** What replies name it by: a question's or a recording's uri, `chapterPost`, or `TABLE_POST`. */
  key: z.string(),
  kind: z.enum(["question", "answer", "secret", "chapter", "place", "table"]),
  at: z.string(),
  /** An answer or a secret. */
  note: ChatNote.optional(),
  /** The question an answer is to. */
  answers: z.string().optional(),
  chapter: z.number().int().optional(),
  /** What a place was called. */
  place: z.string().optional(),
  /** A question whose answers couldn't be read just now. */
  missing: z.boolean().optional(),
  /** Absent when it can't be replied to: not everyone knows it's there. */
  replies: z.object({ count: z.number().int(), latest: z.array(ChatNote) }).optional(),
});
export type ChatPost = z.infer<typeof ChatPost>;

/** Oldest first. `older` asks for the page before this one, if there is one. */
export const ChatPage = z.object({ posts: z.array(ChatPost), older: z.string().optional() });
export type ChatPage = z.infer<typeof ChatPage>;

export const RepliesResponse = z.object({ replies: z.array(ChatNote) });

/** Where a reply is and whose. App state: the recording itself is in their account, or with Antiphony. */
export interface TalkNote {
  uri: string;
  player: string;
  /** The post it's under. */
  under: string;
  to?: string;
  /** In their own account, rather than with Antiphony. */
  kept: boolean;
  createdAt: string;
}
