import { color } from "@bardcast/brand";
import type { PromptAnswer } from "@bardcast/domain";
import { useState, type CSSProperties, type ReactNode } from "react";

const quiet: CSSProperties = { color: color.chalkDim, fontSize: 14, lineHeight: 1.45, margin: 0 };

/** Opens the recorded answers. Their links expire within the hour, so they're fetched on each opening. */
export function HearAnswers({
  label,
  load,
  nameOf,
  buttonStyle,
  style,
  extra,
}: {
  label: string;
  load: () => Promise<PromptAnswer[]>;
  /** Undefined for someone who hasn't made a character yet. */
  nameOf: (characterId: string) => string | undefined;
  buttonStyle: CSSProperties;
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
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, width: "100%", ...style }}>
      <button type="button" style={buttonStyle} aria-expanded={open} disabled={state === "loading"} onClick={() => void toggle()}>
        {open ? "Close" : state === "loading" ? "Loading…" : label}
      </button>
      {state === "failed" && (
        <p role="alert" style={{ color: color.hearthSoft, fontSize: 14, margin: 0 }}>
          We couldn't load that. Try again.
        </p>
      )}
      {open && state.length === 0 && <p style={quiet}>Nothing to hear yet. Try again in a moment.</p>}
      {open &&
        state.map((a) => {
          const name = nameOf(a.characterId) ?? "A new player";
          return (
            <figure key={a.replyUri} style={{ margin: 0, width: "100%", display: "flex", flexDirection: "column", gap: 6 }}>
              <figcaption style={{ fontSize: 14, fontWeight: 600 }}>{name}</figcaption>
              {a.audioUrl && <audio controls preload="none" src={a.audioUrl} aria-label={`${name}'s answer`} style={{ width: "100%" }} />}
              {a.transcript && <blockquote style={quiet}>“{a.transcript}”</blockquote>}
              {extra?.(a, name)}
            </figure>
          );
        })}
    </div>
  );
}
