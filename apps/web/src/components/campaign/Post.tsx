import { Button, Sheet, ShareButton } from "@bardcast/app-kit";
import { color, voiceColor, type Seal } from "@bardcast/brand";
import { HEARD_BY_LINE, type ChatNote, type ChatPost, type GroupMessage, type PromptWithAnswers } from "@bardcast/domain";
import { useState, type CSSProperties, type ReactNode } from "react";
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

/** Where a link or a new message scrolls to: clear of the title above, and the party and the dock below. */
const reach = "scroll-mt-20 scroll-mb-96";

/** All a bubble needs to know of whoever said it. */
type Talker = Pick<Speaker, "name" | "hue" | "you">;

const toneOf = ({ hue }: Talker) => (hue === undefined ? color.words : voiceColor(hue));

/** Something somebody said or asked: you on the right, everyone else on the left. What's behind shows through it. */
export function Bubble({ id, who, aside = false, children }: { id?: string; who: Talker; aside?: boolean; children: ReactNode }) {
  return (
    <article id={id} className={`flex max-w-[84%] min-w-0 flex-col gap-1 rounded-bubble px-3 pt-1.5 pb-2.5 text-words glass ${aside ? "border-dashed" : ""} ${who.you ? "self-end" : "self-start"} ${reach}`} style={{ "--bc-tint": toneOf(who) } as CSSProperties}>
      {children}
    </article>
  );
}

/** What something answers, over it. */
export const Quoted = ({ name, words }: { name: string; words?: string | undefined }) => (
  <p className="truncate border-b border-ground-faint pt-1 pb-1.5 text-note text-words-dim">
    {name}
    {words && `: “${words}”`}
  </p>
);

export const Name = ({ who }: { who: Talker }) => (
  <span className="max-w-32 flex-none truncate text-note font-semibold" style={{ color: toneOf(who) }}>
    {who.you ? "You" : who.name}
  </span>
);

/** They broke character on the path. It goes to the table, and doesn't count. */
function ThatWasMe({ note, onMove }: { note: ChatNote; onMove: (note: ChatNote) => Promise<void> }) {
  const [moving, setMoving] = useState<"no" | "yes" | "failed">("no");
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

/** What someone said out loud. Tap the words to reply; on your own, that shows what else you can do. */
export function SaidPost({
  post,
  whoIs,
  about,
  onReply,
  onMove,
}: {
  post: ChatPost;
  whoIs: WhoIs;
  /** What it answers, if that isn't right above it. */
  about?: { name: string; words?: string | undefined } | undefined;
  /** Undefined when it can't be replied to. */
  onReply: (() => void) | undefined;
  onMove: ((note: ChatNote) => Promise<void>) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const note = post.note!;
  const who = whoIs(note.player);
  const asks = post.path?.asks && whoIs(post.path.asks);
  // What can't be replied to is what the party doesn't know about.
  const quiet = post.aside
    ? "not in character"
    : asks
      ? `to ${asks.you ? "you" : asks.name}`
      : post.thread
        ? undefined
        : `${post.kind === "secret" ? "a secret " : "only "}${who.you ? "to your DM" : "to you"}`;
  const movable = note.movable && !post.aside ? onMove : undefined;
  const words = note.transcript ?? (note.gone ? "This one's been deleted." : "The words are on their way.");
  const press = who.you ? (movable || onReply ? () => setOpen((o) => !o) : undefined) : onReply;
  const said = <span className={`text-pretty wrap-anywhere ${note.transcript ? "text-body" : "text-small text-words-dim"}`}>{words}</span>;
  return (
    <Bubble id={post.key} who={who} aside={post.aside ?? false}>
      {about && <Quoted {...about} />}
      <VoiceNote note={note} name={who.name} tone={toneOf(who)}>
        <Name who={who} />
        {quiet && <span className="truncate text-note text-words-dim">{quiet}</span>}
      </VoiceNote>
      {press ? (
        <Button look="bare" className="text-left [text-shadow:inherit]" aria-expanded={who.you ? open : undefined} aria-label={who.you ? `${words} More` : `${words} Reply to ${who.name}`} onClick={press}>
          {said}
        </Button>
      ) : (
        <p>{said}</p>
      )}
      {open && who.you && (
        <div className="flex flex-wrap gap-x-3">
          {onReply && (
            <Button look="tinyQuiet" className="-ml-2.5" onClick={onReply}>
              Add to this
            </Button>
          )}
          {movable && <ThatWasMe note={note} onMove={movable} />}
        </div>
      )}
    </Bubble>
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
  onReply,
  again,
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
  /** Talk about it, rather than answer it. Undefined when not everyone knows about it. */
  onReply: (() => void) | undefined;
  /** They already have. */
  again: boolean;
}) {
  return (
    <Bubble id={post.key} who={dm}>
      <p className="flex gap-2">
        <Name who={dm} />
        {meta && <span className="truncate text-note text-words-dim">{meta}</span>}
      </p>
      {prompt.scene && <p className="type-small">{prompt.scene}</p>}
      <p className="font-display text-said text-pretty wrap-anywhere">{prompt.title}</p>
      {prompt.heardBy === "dm" && <p className="type-small">{dm.you ? "Only you hear the answers." : HEARD_BY_LINE.dm}</p>}
      {post.missing && <p className="type-small">We couldn't load the answers just now.</p>}
      {status && (
        <p role="status" className="type-small">
          {status}
        </p>
      )}
      {(share || onAnswer || onReply) && (
        <div className="flex flex-wrap items-center gap-2">
          {share && <ShareButton message={share} look="tiny" />}
          {onAnswer && (
            <Button look="tiny" onClick={onAnswer}>
              {again ? "Answer again" : "Answer"}
            </Button>
          )}
          {onReply && (
            <Button look="tinyQuiet" onClick={onReply}>
              Reply
            </Button>
          )}
        </div>
      )}
    </Bubble>
  );
}

/** Something that happened, wide across the chat. */
export function WidePost({ id, children, onReply }: { id: string; children: ReactNode; onReply: (() => void) | undefined }) {
  return (
    <article id={id} className={`relative mt-4 flex flex-col gap-2 ${reach}`}>
      <Sheet className="pt-8">{children}</Sheet>
      {onReply && (
        <Button look="tiny" className="self-start" onClick={onReply}>
          Reply
        </Button>
      )}
    </article>
  );
}

/** The world talking, straight on what's behind. */
export function World({ id, about, children }: { id?: string; about?: string; children: ReactNode }) {
  return (
    <p id={id} className={`max-w-80 self-center px-2 text-center font-display text-plain text-balance text-shadow-ground ${reach}`}>
      {about && <span className="block font-ui text-note text-words-dim">{about}</span>}
      {children}
    </p>
  );
}
