import { color, font } from "@bardcast/brand";
import { HEARD_BY_LINE, type Asked } from "@bardcast/domain";
import { useEffect, useRef, useState } from "react";
import { AnswerRecorder, type AnswerRecorderProps } from "./AnswerRecorder.js";
import { Button } from "./Button.js";
import { Notice } from "./Notice.js";
import { HexKey, PlayGlyph, Sheet } from "./surfaces.js";
import { text } from "./text.js";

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
  apart = false,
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
  /** On a `Stage`: the card is what they're asked, and the wax below it is what they do. */
  apart?: boolean;
}) {
  const [heard, setHeard] = useState(false);
  const card = (
    <Sheet>
      {asked.scene && <p style={text.muted}>{asked.scene}</p>}
      <div style={{ display: "flex", flexWrap: "nowrap", gap: 14, alignItems: "flex-start" }}>
        {hear && <HearIt hear={hear} onPlaying={() => setHeard(true)} />}
        <h2 style={{ fontFamily: font.display, fontWeight: 400, fontSize: 22, lineHeight: 1.3, margin: 0, overflowWrap: "anywhere" }}>{asked.text}</h2>
      </div>
      {/* A browser can't tell us how loud the phone is, so say it once there's something to hear. */}
      {heard && <p style={text.small}>Can't hear it? Turn your volume up.</p>}
      {note && <Notice tone="bad">{note}</Notice>}
      {asked.options && onPick && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          {asked.options.map((o) => (
            <Button key={o.value} disabled={busy} onClick={() => onPick(o.value)}>
              {o.label}
            </Button>
          ))}
        </div>
      )}
      {asked.heardBy && <p style={text.small}>{HEARD_BY_LINE[asked.heardBy]}</p>}
      {!apart && answer && <AnswerRecorder {...answer} />}
    </Sheet>
  );
  return apart ? (
    <>
      {card}
      {answer && <AnswerRecorder {...answer} apart />}
    </>
  ) : (
    card
  );
}

function HearIt({ hear, onPlaying }: { hear: () => Promise<string>; onPlaying: () => void }) {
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
      onPlaying();
    } catch {
      setSilent(true);
    }
  }

  if (silent) return <p style={{ ...text.small, flex: "0 0 84px" }}>No audio for this one yet.</p>;
  return (
    <HexKey size={44} background={color.ink} label="Hear the question" onClick={() => void play()}>
      <PlayGlyph size={40} fill={color.vellum} />
    </HexKey>
  );
}
