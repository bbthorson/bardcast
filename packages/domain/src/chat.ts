import { z } from "zod";

/**
 * A campaign as a group chat (docs/table-talk.md). Main posts are the game:
 * the DM's questions, what the characters answer, places and chapters. Under
 * any the whole party can see, people talk as themselves, and nothing they say
 * there is learned from or told in a chapter. On the path (./path.ts) it's the
 * characters talking, replies too, and it counts.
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
  /** Theirs, said on the path, and they can still say "That was me". */
  movable: z.boolean().optional(),
  /** They deleted it, and only the replies to it are left. */
  gone: z.boolean().optional(),
});
export type ChatNote = z.infer<typeof ChatNote>;

export const ChatPost = z.object({
  /** What replies name it by: a question's or a recording's uri, `chapterPost`, or `TABLE_POST`. */
  key: z.string(),
  kind: z.enum(["question", "answer", "secret", "chapter", "place", "table", "arrival"]),
  at: z.string(),
  /** An answer or a secret. */
  note: ChatNote.optional(),
  /** The question an answer is to. */
  answers: z.string().optional(),
  /**
   * Said on the path, and who to, if to one person. Its `kind` is still "answer": an
   * installed app from before the path refuses a kind it doesn't know.
   */
  path: z.object({ asks: z.string().optional() }).optional(),
  chapter: z.number().int().optional(),
  /** Who came in, and what's said of it, with `{name}` for them. */
  arrived: z.object({ player: z.string(), line: z.string() }).optional(),
  /** What a place was called. */
  place: z.string().optional(),
  /** A question whose answers couldn't be read just now. */
  missing: z.boolean().optional(),
  /** Absent when it can't be replied to: not everyone knows it's there. */
  replies: z.object({ count: z.number().int(), latest: z.array(ChatNote) }).optional(),
  /**
   * In one stream, which has no `replies`: what a reply to this is `under`. Absent when it can't be replied to.
   * `path` is there too if a character can say that reply.
   */
  thread: z.string().optional(),
  /** In one stream, what this answers, by its `key`, and whoever said that. */
  answering: z.object({ key: z.string(), player: z.string().optional() }).optional(),
  /** In one stream: somebody talking as themselves, so it's no part of the story. */
  aside: z.boolean().optional(),
});
export type ChatPost = z.infer<typeof ChatPost>;

/** Oldest first. `older` asks for the page before this one, if there is one. */
export const ChatPage = z.object({
  posts: z.array(ChatPost),
  older: z.string().optional(),
  /** The party's on the path. `starter` is something to talk about, when it's gone quiet, and who to ask, if it's about someone. */
  path: z.object({ starter: z.object({ line: z.string(), asks: z.string().optional() }).optional() }).optional(),
});
export type ChatPage = z.infer<typeof ChatPage>;

export const RepliesResponse = z.object({ replies: z.array(ChatNote) });

/** Where something said in the chat is and whose, unless it's an answer. App state: the recording itself is in their account, or with Antiphony. */
export interface TalkNote {
  uri: string;
  player: string;
  /** The post it's under. `PATH_POST` for a post of its own on the path. */
  under: string;
  to?: string;
  /** The character who said it. Absent when it was somebody as themselves. */
  as?: string;
  /** The one player a path post is put to. */
  asks?: string;
  /** Its stretch of path is over, so it counts, and can't be taken back to the table. */
  settled?: string;
  /** The character has been learned from it. */
  learned?: true;
  /** Its player deleted the recording, and people had already replied. */
  gone?: true;
  /** In their own account, rather than with Antiphony. */
  kept: boolean;
  createdAt: string;
}

/** Said above the wax to somebody who's just walked in, until they've said something (docs/onboarding.md). Null if there's nobody to turn round. */
export function firstLineFor(others: readonly string[]): string | null {
  const [only, ...more] = others;
  if (only === undefined) return null;
  return more.length > 0 ? "They've all turned to look at you. Say something." : `${only} has turned to look at you. Say something.`;
}
