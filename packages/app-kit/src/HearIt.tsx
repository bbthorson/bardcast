import { color } from "@bardcast/brand";
import { useEffect, useRef, useState } from "react";
import { HexKey, PlayGlyph } from "./surfaces.js";

/** Hear a question asked. `tone` is the asker's colour; `hear` fetches a link on each play, since links expire. Without it, the voice is still being made. */
export function HearIt({ hear, tone }: { hear: (() => Promise<string>) | undefined; tone: string }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [heard, setHeard] = useState<"no" | "yes" | "silent">("no");
  useEffect(() => () => audio.current?.pause(), []);

  async function play() {
    if (!hear) return;
    try {
      const url = await hear();
      audio.current?.pause();
      audio.current = new Audio(url);
      await audio.current.play();
      setHeard("yes");
    } catch {
      setHeard("silent");
    }
  }

  if (!hear) {
    return (
      <span className="hex grid size-9 flex-none place-items-center bg-ground-faint" role="img" aria-label="Its voice is on the way">
        <PlayGlyph size={32} fill={color.ground} />
      </span>
    );
  }
  return (
    <>
      <HexKey size={36} background={tone} label="Hear the question" onClick={() => void play()}>
        <PlayGlyph size={32} fill={color.ground} />
      </HexKey>
      {/* A browser can't tell us how loud the phone is, so say it once there's something to hear. */}
      <span role="status" className="order-last text-note text-words-dim empty:hidden">
        {heard === "silent" ? "No audio for this one yet." : heard === "yes" ? "Can't hear it? Turn your volume up." : null}
      </span>
    </>
  );
}
