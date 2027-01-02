import { Button, useViewport } from "@bardcast/app-kit";
import { voiceColor, voiceHues } from "@bardcast/brand";
import type { AtTheFire, ChatNote } from "@bardcast/domain";
import { useCallback, useMemo, useState } from "react";
import { lineUrl } from "../api.js";
import { SIDEWAYS } from "../screens/landing/Camp.js";
import { PlayThrough, VoiceNote } from "./campaign/notes.js";
import { Speech } from "./Stage.js";

/**
 * What friends left for whoever joins next, one at a time so there's still a fire
 * to see. Playing one goes on to the next, and its words are there either way.
 */
export function FireLines({ code, friends, onSpeaking }: { code: string; friends: AtTheFire["friends"]; /** Told whose turn it is, by where they sit. */ onSpeaking: (seat: number | null) => void }) {
  const said = useMemo(() => friends.flatMap((f, seat) => (f.line ? [{ ...f, seat, line: f.line }] : [])), [friends]);
  const notes = useMemo(() => said.map((f): ChatNote => ({ uri: f.line.id, player: f.name, audioUrl: lineUrl(code, f.line.id), createdAt: "" })), [said, code]);
  const [at, setAt] = useState(0);
  const onPlaying = useCallback(
    (id: string | null) => {
      const now = said.findIndex((f) => f.line.id === id);
      if (now >= 0) setAt(now);
      onSpeaking(said[now]?.seat ?? null);
    },
    [said, onSpeaking],
  );
  const { vh } = useViewport();
  const now = said[at];
  if (!now) return null;
  const hue = voiceHues[now.place % voiceHues.length]!;
  return (
    // The same address works for as long as the invite does, so there's no new one to get.
    <PlayThrough notes={notes} renew={async () => notes} onPlaying={onPlaying}>
      <div className={`flex gap-x-2 ${vh < SIDEWAYS ? "items-end" : "flex-col"}`} aria-live="polite">
        <Speech key={now.line.id} who={now.name} hue={hue} sound={(name) => <VoiceNote note={notes[at]!} name={now.name} tone={voiceColor(hue, "sheet")}>{name}</VoiceNote>}>
          {now.line.words ? `“${now.line.words}”` : "Left you something to hear."}
        </Speech>
        {said.length > 1 && (
          <Button look="quietGround" className="h-11 self-start px-3.5" onClick={() => setAt((at + 1) % said.length)}>
            {at + 1} of {said.length} · Next
          </Button>
        )}
      </div>
    </PlayThrough>
  );
}
