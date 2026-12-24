import type { PromptAnswer } from "@bardcast/domain";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "./Button.js";
import { Notice } from "./Notice.js";

/** Opens the recorded answers. Their links expire within the hour, so they're fetched on each opening. */
export function HearAnswers({
  label,
  load,
  nameOf,
  style,
  extra,
}: {
  label: string;
  load: () => Promise<PromptAnswer[]>;
  /** Undefined for someone who hasn't made a character yet. */
  nameOf: (characterId: string) => string | undefined;
  style?: CSSProperties;
  /** Anything more an app offers with an answer. */
  extra?: (answer: PromptAnswer, name: string) => ReactNode;
}) {
  const [state, setState] = useState<"closed" | "loading" | "failed" | PromptAnswer[]>("closed");
  const open = Array.isArray(state);

  async function toggle() {
    if (open) return setState("closed");
    setState("loading");
    setState(await load().catch(() => "failed" as const));
  }

  return (
    <div className="flex w-full flex-col items-start gap-3" style={style}>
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
