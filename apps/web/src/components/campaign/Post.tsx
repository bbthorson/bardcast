import { Button, SealMark, ShareButton, Sheet } from "@bardcast/app-kit";
import { voiceColor, type Seal } from "@bardcast/brand";
import { HEARD_BY_LINE, type ChatNote, type ChatPost, type GroupMessage, type PromptWithAnswers } from "@bardcast/domain";
import { useState, type ReactNode } from "react";
import { smoked } from "../Stage.js";
import { VoiceNote } from "./notes.js";

/** Someone at the table, as the chat shows them. */
export interface Speaker {
  /** Their character, or "Your DM". */
  name: string;
  handle?: string | undefined;
  /** Their voice's colour. A DM who isn't playing has none. */
  hue?: number | undefined;
  seal: Seal;
  you: boolean;
}
export type WhoIs = (did: string) => Speaker;

/** Where a link or a new message scrolls to: clear of the title above and the dock below. */
const reach = "scroll-mt-20 scroll-mb-72";

/** Something somebody said or asked: you on the right, everyone else on the left. */
function Bubble({ who, meta, children }: { who: Speaker; meta?: ReactNode; children: ReactNode }) {
  const { you, hue, seal, name } = who;
  return (
    <div className={`flex max-w-[92%] items-end gap-2 ${you ? "flex-row-reverse self-end" : "self-start"}`}>
      <SealMark seal={seal} size={34} />
      <div className={`flex min-w-0 flex-col gap-2 rounded-card px-3.5 pt-2.5 pb-3 shadow-card ${you ? "border border-felt-worn bg-felt-raised text-chalk text-shadow-none" : "surface-vellum"}`}>
        <p className="flex flex-wrap items-baseline gap-x-2 text-note">
          <span className="font-semibold" style={{ color: hue === undefined ? undefined : voiceColor(hue, you ? "felt" : "vellum") }}>
            {you ? `You · ${name}` : name}
          </span>
          {meta && <span className="type-meta">{meta}</span>}
        </p>
        {children}
      </div>
    </div>
  );
}

/** They broke character on the path. It goes to the table, and doesn't count. */
function ThatWasMe({ note, onMove }: { note: ChatNote; onMove: ((note: ChatNote) => Promise<void>) | undefined }) {
  const [moving, setMoving] = useState<"no" | "yes" | "failed">("no");
  if (!note.movable || !onMove) return null;
  return (
    <Button
      look="tinyQuiet"
      className="-ml-2.5 self-start"
      disabled={moving === "yes"}
      onClick={() => {
        setMoving("yes");
        void onMove(note).then(() => setMoving("no"), () => setMoving("failed"));
      }}
    >
      {moving === "yes" ? "Moving…" : moving === "failed" ? "That didn't work. Try again" : "That was me, not them"}
    </Button>
  );
}

/** What a character said out loud, or told the DM. */
export function NotePost({ post, whoIs, onMove, children }: { post: ChatPost; whoIs: WhoIs; onMove?: ((note: ChatNote) => Promise<void>) | undefined; children?: ReactNode }) {
  const note = post.note!;
  const who = whoIs(note.player);
  // What can't be replied to is what the party doesn't know about.
  const to = post.path?.asks && whoIs(post.path.asks);
  const quiet = post.path ? (to ? `to ${to.you ? "you" : to.name}` : "on the path") : post.replies ? undefined : `${post.kind === "secret" ? "a secret, " : ""}${who.you ? "only your DM hears this" : "told only to you"}`;
  return (
    <article id={post.key} className={`flex flex-col gap-2 ${reach}`}>
      <Bubble who={who} meta={quiet}>
        <VoiceNote note={note} name={who.name} hue={who.hue} ground={who.you ? "felt" : "vellum"} />
        <ThatWasMe note={note} onMove={onMove} />
      </Bubble>
      {children}
    </article>
  );
}

/** What the DM asked, and how it's going. */
export function QuestionPost({
  post,
  prompt,
  dm,
  meta,
  status,
  share,
  onAnswer,
  again,
  children,
}: {
  post: ChatPost;
  prompt: PromptWithAnswers;
  dm: Speaker;
  /** Who it's for, or where it was found. */
  meta?: string | undefined;
  /** Who it's still waiting on, in words. */
  status?: string | undefined;
  /** For a DM to nudge people where they already talk. */
  share: GroupMessage | null;
  /** Undefined when it isn't theirs to answer, or there's no time left to. */
  onAnswer?: (() => void) | undefined;
  /** They already have. */
  again: boolean;
  children?: ReactNode;
}) {
  return (
    <article id={post.key} className={`flex flex-col gap-2 ${reach}`}>
      <Bubble who={dm} meta={meta}>
        {prompt.scene && <p className="type-muted">{prompt.scene}</p>}
        <p className="font-display text-prompt leading-[1.35] text-pretty wrap-anywhere">{prompt.title}</p>
        {prompt.heardBy === "dm" && <p className="type-small">{dm.you ? "Only you hear the answers." : HEARD_BY_LINE.dm}</p>}
        {post.missing && <p className="type-small">We couldn't load the answers just now.</p>}
        {status && (
          <p role="status" className="type-small">
            {status}
          </p>
        )}
        {share && <ShareButton message={share} look="tiny" />}
        {onAnswer && (
          <Button look="tiny" className="self-start" onClick={onAnswer}>
            {again ? "Answer again" : "Answer this one"}
          </Button>
        )}
      </Bubble>
      {children}
    </article>
  );
}

/** Whatever isn't about anything else. Always open, so nobody needs a message to reply to. */
export function TablePost({ post, children }: { post: ChatPost; children: ReactNode }) {
  return (
    <article id={post.key} className={`flex flex-col gap-2 ${reach}`}>
      <div className={`${smoked} flex flex-col gap-1 text-center`}>
        <h2 className="type-h3">At the table</h2>
        <p className="type-small text-on">Running late? Bringing snacks? Say it here, as yourself. None of it goes in the story.</p>
      </div>
      {children}
    </article>
  );
}

/** Something that happened, wide across the chat. */
export function WidePost({ id, children, under }: { id: string; children: ReactNode; under?: ReactNode }) {
  return (
    <article id={id} className={`relative mt-4 flex flex-col gap-2 ${reach}`}>
      <Sheet className="pt-8">{children}</Sheet>
      {under}
    </article>
  );
}

/**
 * What people said about a post, as themselves, or on the path as their
 * characters: the last couple, to hear right here, and the rest when asked for.
 */
export function Replies({ post, whole, whoIs, onOpen, onReply, onMove }: { post: ChatPost; /** Every reply is here. */ whole: boolean; whoIs: WhoIs; onOpen: () => Promise<void>; onReply: ((to?: ChatNote) => void) | undefined; onMove: ((note: ChatNote) => Promise<void>) | undefined }) {
  const [opening, setOpening] = useState<"no" | "yes" | "failed">("no");
  if (!post.replies) return null;
  const { count, latest } = post.replies;

  async function open() {
    setOpening("yes");
    setOpening(await onOpen().then(() => "no" as const, () => "failed" as const));
  }

  const reply = onReply && (
    <Button look="tiny" className="self-start" onClick={() => onReply()}>
      Reply
    </Button>
  );
  // Beside whoever said it.
  const mine = post.note !== undefined && whoIs(post.note.player).you;
  if (count === 0) return reply && <div className={`mx-10.5 flex ${mine ? "justify-end" : ""}`}>{reply}</div>;
  return (
    <section aria-label={`${count} ${count === 1 ? "reply" : "replies"}`} className={`${smoked} ${mine ? "mr-10.5" : "ml-10.5"} flex flex-col gap-3`}>
      {!whole && count > latest.length && (
        <Button look="tinyQuiet" className="-ml-2.5 self-start text-on" disabled={opening === "yes"} onClick={() => void open()}>
          {opening === "yes" ? "Loading…" : opening === "failed" ? "We couldn't load them. Try again" : `Show all ${count} replies`}
        </Button>
      )}
      {latest.map((n) => {
        const who = whoIs(n.player);
        const follows = n.to && latest.find((m) => m.uri === n.to);
        return (
          <div key={n.uri} id={n.uri} className={`flex flex-col gap-1 ${reach}`}>
            <p className="flex flex-wrap items-center gap-x-2 text-note">
              <span className="font-semibold" style={{ color: who.hue === undefined ? undefined : voiceColor(who.hue, "felt") }}>
                {who.you ? (post.path ? `You · ${who.name}` : "You") : who.name}
              </span>
              <span className="type-meta">{follows ? `to ${whoIs(follows.player).you ? "you" : whoIs(follows.player).name}` : who.handle && !who.you ? `@${who.handle}` : ""}</span>
              {onReply && !who.you && (
                <Button look="tinyQuiet" className="ml-auto" aria-label={`Reply to ${who.name}`} onClick={() => onReply(n)}>
                  Reply
                </Button>
              )}
            </p>
            <VoiceNote note={n} name={who.name} hue={who.hue} ground="felt" small />
            <ThatWasMe note={n} onMove={onMove} />
          </div>
        );
      })}
      {reply}
    </section>
  );
}
