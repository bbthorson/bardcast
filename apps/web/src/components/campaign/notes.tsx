import { HexKey, Notice, PlayGlyph } from "@bardcast/app-kit";
import { color, voiceColor } from "@bardcast/brand";
import type { ChatNote } from "@bardcast/domain";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { playAlone } from "../../sound.js";
import { EpisodeWave } from "../../ui.js";

interface Playing {
  uri: string | null;
  going: boolean;
  /** How far through, 0 to 1. */
  progress: number;
  failed: string | null;
  toggle: (uri: string) => void;
  seek: (uri: string, fraction: number) => void;
}

const Notes = createContext<Playing | null>(null);

/**
 * Plays the notes inside it, each going on to the next, so catching up is one
 * tap. One player for all of them: a phone only lets a page go on to another
 * recording with the one that was tapped.
 */
export function PlayThrough({ notes, renew, children }: { notes: ChatNote[]; /** The same notes with new links, when theirs have expired. */ renew: () => Promise<ChatNote[]>; children: ReactNode }) {
  const [now, setNow] = useState<{ uri: string | null; going: boolean; progress: number; failed: string | null }>({ uri: null, going: false, progress: 0, failed: null });
  const latest = useRef({ notes, renew });
  useEffect(() => {
    latest.current = { notes, renew };
  }, [notes, renew]);

  const player = useMemo(() => {
    let el: HTMLAudioElement | null = null;
    let on: string | null = null;
    let renewed = false;

    const start = (uri: string, from = latest.current.notes) => {
      const url = from.find((n) => n.uri === uri)?.audioUrl;
      if (!url) return;
      if (!el) {
        el = new Audio();
        el.addEventListener("timeupdate", () => {
          if (el && el.duration > 0 && Number.isFinite(el.duration)) setNow((s) => ({ ...s, progress: el!.currentTime / el!.duration }));
        });
        el.addEventListener("pause", () => setNow((s) => ({ ...s, going: false })));
        el.addEventListener("playing", () => {
          renewed = false;
          setNow((s) => ({ ...s, going: true }));
        });
        el.addEventListener("ended", () => {
          const all = latest.current.notes;
          const next = all[all.findIndex((n) => n.uri === on) + 1];
          if (next && next.uri !== on) start(next.uri);
          else setNow({ uri: null, going: false, progress: 0, failed: null });
        });
        el.addEventListener("error", () => void again());
      }
      on = uri;
      el.src = url;
      setNow({ uri, going: true, progress: 0, failed: null });
      // What went wrong arrives as an "error" too, unless it was only interrupted.
      playAlone(el).catch(() => setNow((s) => (s.uri === uri ? { ...s, going: false } : s)));
    };

    /** Most likely its link has expired. Get another, once. */
    const again = async () => {
      const uri = on;
      if (!uri) return;
      if (!renewed) {
        renewed = true;
        const fresh = await latest.current.renew().catch(() => []);
        if (on !== uri) return;
        if (fresh.some((n) => n.uri === uri)) return start(uri, fresh);
      }
      renewed = false;
      setNow({ uri, going: false, progress: 0, failed: uri });
    };

    return {
      toggle: (uri: string) => {
        if (on !== uri || !el || el.ended || el.error) return start(uri);
        if (el.paused) void playAlone(el).catch(() => undefined);
        else el.pause();
      },
      seek: (uri: string, fraction: number) => {
        if (on !== uri || !el || !Number.isFinite(el.duration)) return;
        el.currentTime = fraction * el.duration;
      },
      stop: () => {
        on = null;
        el?.pause();
      },
    };
  }, []);
  useEffect(() => () => player.stop(), [player]);

  const value = useMemo(() => ({ ...now, toggle: player.toggle, seek: player.seek }), [now, player]);
  return <Notes value={value}>{children}</Notes>;
}

/** One voice note: play it, see how far it's got, and read it if you can't listen. */
export function VoiceNote({ note, name, hue, ground, small = false }: { note: ChatNote; name: string; /** Their voice's colour. A DM who isn't playing has none. */ hue?: number | undefined; ground: "felt" | "vellum"; small?: boolean }) {
  const playing = useContext(Notes)!;
  const mine = playing.uri === note.uri;
  const felt = ground === "felt";
  const tone = hue === undefined ? (felt ? color.chalk : color.ink) : voiceColor(hue, ground);
  const going = mine && playing.going;
  return (
    <div className="flex flex-col gap-1.5">
      {note.audioUrl ? (
        <div className="flex items-center gap-2.5">
          <HexKey size={small ? 36 : 44} background={tone} label={going ? `Pause ${name}` : `Play ${name}`} onClick={() => playing.toggle(note.uri)}>
            {going ? <span className="font-mono text-note font-bold" style={{ color: felt ? color.felt : color.vellum }}>||</span> : <PlayGlyph size={small ? 32 : 40} fill={felt ? color.felt : color.vellum} />}
          </HexKey>
          <EpisodeWave
            seed={note.uri}
            bars={small ? 22 : 28}
            height={small ? 18 : 26}
            segments={[["note", 1]]}
            // Dimmed ahead of where it's got to, and only while it's the one playing.
            played={mine ? playing.progress : 1}
            colorOf={() => tone}
            {...(mine ? { onSeek: (f: number) => playing.seek(note.uri, f) } : {})}
          />
        </div>
      ) : (
        <p className="type-small">{note.gone ? "This one's been deleted." : "This one isn't ready to play yet."}</p>
      )}
      {playing.failed === note.uri && <Notice tone="bad">We couldn't play that. Try again.</Notice>}
      {note.transcript && <p className={`wrap-anywhere text-pretty ${small ? "text-small" : "font-display text-said"}`}>{note.transcript}</p>}
    </div>
  );
}
