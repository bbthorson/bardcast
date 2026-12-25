import type { PromptAnswer } from "@bardcast/domain";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "./Button.js";
import { Notice } from "./Notice.js";

/** Opens the recorded answers. Their links expire within the hour, so they're fetched on each opening. */
export function HearAnswers({
  label,
  count,
  load,
  nameOf,
  className = "",
  extra,
}: {
  label: string;
  /** How many there are, if that's known: while they're open, one more is added without disturbing the one that's playing. */
  count?: number | undefined;
  load: () => Promise<PromptAnswer[]>;
  /** Undefined for someone who hasn't made a character yet. */
  nameOf: (characterId: string) => string | undefined;
  className?: string;
  /** Anything more an app offers with an answer. */
  extra?: (answer: PromptAnswer, name: string) => ReactNode;
}) {
  const [state, setState] = useState<"closed" | "loading" | "failed" | PromptAnswer[]>("closed");
  const open = Array.isArray(state);

  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  }, [load]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    latest.current().then(
      (now) => {
        // Fetching them again signs new links, and a new link would start a recording over.
        if (!cancelled) setState((was) => (Array.isArray(was) ? now.map((a) => ({ ...a, audioUrl: was.find((w) => w.replyUri === a.replyUri)?.audioUrl ?? a.audioUrl })) : was));
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
    // Only for a new one: opening them has just fetched them.
  }, [count]);

  async function toggle() {
    if (open) return setState("closed");
    setState("loading");
    setState(await load().catch(() => "failed" as const));
  }

  return (
    <div className={`flex w-full flex-col items-start gap-3 ${className}`}>
      <Button aria-expanded={open} disabled={state === "loading"} onClick={() => void toggle()}>
        {open ? "Close" : state === "loading" ? "Loading…" : label}
      </Button>
      {state === "failed" && (
        <Notice tone="bad">We couldn't load that. Try again.</Notice>
      )}
      {open && state.length === 0 && <p className="type-small">Nothing to hear yet. Try again in a moment.</p>}
      {open &&
        state.map((a) => {
          const name = nameOf(a.characterId) ?? "A new player";
          return (
            <figure key={a.replyUri} className="flex w-full flex-col gap-1.5">
              <figcaption className="text-label font-semibold">{name}</figcaption>
              {a.audioUrl && <audio controls preload="none" src={a.audioUrl} aria-label={`${name}'s answer`} className="w-full" />}
              {a.transcript && <blockquote className="type-small">“{a.transcript}”</blockquote>}
              {extra?.(a, name)}
            </figure>
          );
        })}
    </div>
  );
}
