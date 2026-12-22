import { color, font, on } from "@bardcast/brand";
import { HEARD_BY_LINE, type Asked } from "@bardcast/domain";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { AnswerRecorder, type AnswerRecorderProps } from "./AnswerRecorder.js";
import { buttons } from "./buttons.js";
import { HexKey, PlayGlyph, Sheet } from "./surfaces.js";

const plain: CSSProperties = { color: on.dim, fontSize: 15, lineHeight: 1.45, margin: 0 };

/**
 * One question, and answering it. Everything it says comes from `asked`: give it
 * a `key` per question, so each gets a fresh recorder.
 */
export function QuestionSheet({
  asked,
  note,
  hear,
  onPick,
  busy = false,
  answer,
}: {
  asked: Asked;
  /** Why they're being asked again. */
  note?: string | undefined;
  /** A link to hear it asked. Fetched on each play, since links expire. */
  hear?: (() => Promise<string>) | undefined;
  /** They tapped one of `asked.options`. */
  onPick?: ((value: string) => void) | undefined;
  busy?: boolean;
  /** How they answer out loud. Leave it out when tapping an option is the only way. */
  answer?: AnswerRecorderProps | undefined;
}) {
  return (
    <Sheet>
      {asked.scene && <p style={plain}>{asked.scene}</p>}
      <div style={{ display: "flex", flexWrap: "nowrap", gap: 14, alignItems: "flex-start" }}>
        {hear && <HearIt hear={hear} />}
        <h2 style={{ fontFamily: font.display, fontWeight: 400, fontSize: 22, lineHeight: 1.3, margin: 0, overflowWrap: "anywhere" }}>{asked.text}</h2>
      </div>
      {note && <p style={{ ...plain, color: on.bad }}>{note}</p>}
      {asked.options && onPick && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          {asked.options.map((o) => (
            <button key={o.value} type="button" style={buttons.compact} disabled={busy} onClick={() => onPick(o.value)}>
              {o.label}
            </button>
          ))}
        </div>
      )}
      {asked.heardBy && <p style={{ ...plain, fontSize: 14 }}>{HEARD_BY_LINE[asked.heardBy]}</p>}
      {answer && <AnswerRecorder {...answer} />}
    </Sheet>
  );
}

function HearIt({ hear }: { hear: () => Promise<string> }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [silent, setSilent] = useState(false);
  useEffect(() => () => audio.current?.pause(), []);

  async function play() {
    try {
      const url = await hear();
      audio.current?.pause();
      audio.current = new Audio(url);
      await audio.current.play();
      setSilent(false);
    } catch {
      setSilent(true);
    }
  }

  if (silent) return <p style={{ ...plain, fontSize: 14, flex: "0 0 84px" }}>No audio for this one yet.</p>;
  return (
    <HexKey size={44} background={color.ink} label="Hear the question" onClick={() => void play()}>
      <PlayGlyph size={40} fill={color.vellum} />
    </HexKey>
  );
}
