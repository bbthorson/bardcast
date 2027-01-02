import { Button, HexKey, Notice, PlayGlyph } from "@bardcast/app-kit";
import { color } from "@bardcast/brand";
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
export function PlayThrough({ notes, renew, onPlaying, children }: { notes: ChatNote[]; /** The same notes with new links, when theirs have expired. */ renew: () => Promise<ChatNote[]>; /** Told which one is being heard, or null. */ onPlaying: (uri: string | null) => void; children: ReactNode }) {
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

  const hearing = now.going ? now.uri : null;
  useEffect(() => onPlaying(hearing), [hearing, onPlaying]);

  const value = useMemo(() => ({ ...now, toggle: player.toggle, seek: player.seek }), [now, player]);
  return <Notes value={value}>{children}</Notes>;
}

/** Catch up from here, one going on to the next. */
export function ListenFrom({ note, children }: { note: ChatNote; children: ReactNode }) {
  const playing = useContext(Notes)!;
  return (
    <Button
      look="sheet"
      className="self-center"
      onClick={() => {
        if (playing.uri) return playing.toggle(playing.uri);
        document.getElementById(note.uri)?.scrollIntoView();
        playing.toggle(note.uri);
      }}
    >
      {playing.going ? "Pause" : playing.uri ? "Go on" : children}
    </Button>
  );
}

/** One voice note, on a line: play it, whose it is (`children`), and how far it's got. Its words go under it. */
export function VoiceNote({ note, name, tone, children }: { note: ChatNote; name: string; /** Their voice's colour. */ tone: string; children: ReactNode }) {
  const playing = useContext(Notes)!;
  const mine = playing.uri === note.uri;
  const going = mine && playing.going;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-9 items-center gap-2">
        {note.audioUrl && (
          <HexKey size={36} background={tone} label={going ? `Pause ${name}` : `Play ${name}`} onClick={() => playing.toggle(note.uri)}>
            {going ? <span className="font-mono text-note font-bold text-ground">||</span> : <PlayGlyph size={32} fill={color.ground} />}
          </HexKey>
        )}
        {children}
        {note.audioUrl && (
          <EpisodeWave
            seed={note.uri}
            bars={16}
            step={4}
            height={16}
            segments={[["note", 1]]}
            // Dimmed ahead of where it's got to, and only while it's the one playing.
            played={mine ? playing.progress : 1}
            colorOf={() => tone}
            {...(mine ? { onSeek: (f: number) => playing.seek(note.uri, f) } : {})}
          />
        )}
      </div>
      {playing.failed === note.uri && <Notice tone="bad">We couldn't play that. Try again.</Notice>}
    </div>
  );
}
