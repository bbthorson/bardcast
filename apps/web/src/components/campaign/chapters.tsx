import { Button, HexKey, Notice, PlayGlyph, SealMark, ShareButton } from "@bardcast/app-kit";
import { color, on, voiceColor, type Seal } from "@bardcast/brand";
import type { GroupMessage, PartyReadiness } from "@bardcast/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { readinessOf, type ChapterView, type PartyMember } from "../../fixtures/gawain.js";
import { Die, EpisodeWave, HandNote, SplatterStain } from "../../ui.js";

export function ToldChapter({ ch, partyList, share, isNew, onStart }: { ch: ChapterView; partyList: PartyMember[]; share: GroupMessage | null; isNew: boolean; onStart: () => void }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(ch.played ?? 0);
  const [playError, setPlayError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, [ch.audioRef]);

  const colorOfSpeaker = useCallback(
    (speaker: string) => {
      const member = partyList.find((p) => p.id === speaker);
      return member ? voiceColor(member.hue, "vellum") : color.ink;
    },
    [partyList],
  );

  const labelOfSpeaker = useCallback(
    (speaker: string) => {
      if (speaker === "narrator") return "Narrator";
      const member = partyList.find((p) => p.id === speaker);
      return member ? member.shortName : speaker;
    },
    [partyList],
  );

  function togglePlay() {
    if (!ch.audioRef) return;
    setPlayError(null);
    let el = audioRef.current;
    if (!el) {
      el = new Audio(ch.audioRef);
      el.addEventListener("timeupdate", () => {
        if (el && el.duration > 0) setProgress(el.currentTime / el.duration);
      });
      el.addEventListener("ended", () => {
        setPlaying(false);
        setProgress(1);
      });
      el.addEventListener("pause", () => setPlaying(false));
      el.addEventListener("error", () => {
        setPlaying(false);
        setPlayError("Could not play this chapter's audio.");
      });
      audioRef.current = el;
    }
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      el.play()
        .then(() => {
          setPlaying(true);
          if (isNew) onStart();
        })
        .catch(() => {
          setPlaying(false);
          setPlayError("Could not start audio playback.");
        });
    }
  }

  function handleSeek(frac: number) {
    const el = audioRef.current;
    if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    el.currentTime = frac * el.duration;
    setProgress(frac);
  }

  return (
    <div className="flex min-w-0 flex-col gap-2.5 pb-2.5">
      <span className="type-meta">
        {isNew && <span className="text-on-good">new · </span>}told · {ch.when} · {ch.minutes} min
      </span>
      <h2 className="type-h2">{ch.title}</h2>
      <div className="flex items-center gap-2.5">
        {/* No audio, no button: the waveform still shows who speaks when. */}
        {ch.audioRef && (
          <HexKey size={44} background={playing ? color.candle : color.ink} label={playing ? `Pause ${ch.title}` : `Play ${ch.title}`} onClick={togglePlay}>
            {playing ? (
              <span className="font-mono text-note font-bold text-felt">||</span>
            ) : (
              <PlayGlyph size={40} fill={color.vellum} />
            )}
          </HexKey>
        )}
        <EpisodeWave
          seed={`ch${ch.numeral}`}
          bars={46}
          height={30}
          segments={ch.segments ?? []}
          // Nothing to play means nothing left to hear, so it isn't dimmed.
          played={ch.audioRef ? progress : 1}
          colorOf={colorOfSpeaker}
          {...(ch.audioRef ? { onSeek: handleSeek } : {})}
        />
      </div>
      {playError && <Notice tone="bad">{playError}</Notice>}
      <ul className="mt-1.5 flex list-none flex-col gap-2">
        {ch.beats?.map((b, bi) => {
          const who = partyList.find((p) => p.id === b.who);
          return (
            <li key={`${bi}-${b.text}`} className="flex items-start gap-2.5 text-label leading-[1.4] text-on-dim">
              <span className="mt-1.75 size-1.5 flex-none rounded-full" style={{ background: who ? voiceColor(who.hue, "vellum") : color.ink }} />
              <span className="min-w-0 flex-1">
                {b.text}
                {b.decisionNode && (
                  <span className="type-meta ml-2 rounded-chip border border-on-line px-1.25 py-px text-mini">
                    decision
                  </span>
                )}
              </span>
              {b.roll && <Die ground="vellum" {...b.roll} />}
            </li>
          );
        })}
      </ul>
      {ch.script && ch.script.length > 0 && (
        <details
          className="mt-1"
          onToggle={(e) => {
            // With nothing to play, reading it is how you catch up.
            if (e.currentTarget.open && !ch.audioRef && isNew) onStart();
          }}
        >
          <summary className="type-meta cursor-pointer">
            Read script ({ch.script.length} {ch.script.length === 1 ? "line" : "lines"})
          </summary>
          <div className="mt-2 flex flex-col gap-2 rounded-well border border-on-line bg-on-well p-3 text-note leading-[1.45]">
            {ch.script.map((line, li) =>
              line.spoken === false ? (
                <div key={li} className={`type-meta italic ${li > 0 ? "border-t border-t-on-line pt-2" : "pt-0"}`}>
                  {line.text}
                </div>
              ) : (
                <div key={li}>
                  <span className="font-semibold" style={{ color: colorOfSpeaker(line.speaker) }}>
                    {labelOfSpeaker(line.speaker)}:
                  </span>{" "}
                  {line.direction && (
                    <span className="mr-1 text-on-dim italic">
                      [{line.direction}]
                    </span>
                  )}
                  <span className="text-on-dim">{line.text}</span>
                </div>
              ),
            )}
          </div>
        </details>
      )}
      {share && <ShareButton message={share} />}
    </div>
  );
}

/** What someone still has to do, in words rather than counts. */
const NEEDS = { sheet: "needs a sheet", behavior: "needs more answers", voice: "needs voice" } as const;

export function GatheringChapter({
  ch,
  seals,
  partyList,
  readiness,
  hrefOf,
}: {
  ch: ChapterView;
  seals: Record<string, Seal>;
  partyList: PartyMember[];
  readiness: PartyReadiness | null;
  /** A character's sheet here. */
  hrefOf: (characterId: string) => string;
}) {
  const rows = partyList.map((p) => {
    const live = readiness?.perCharacter[p.id];
    if (live) {
      const status = live.ready ? "ready" : live.nextFocus ? NEEDS[live.nextFocus] : "gathering";
      return {
        p,
        r: {
          axes: [live.sheet.progress, live.behavior.progress, live.voice.progress] as [number, number, number],
          ready: live.ready,
          status,
        },
      };
    }
    return { p, r: readinessOf(p) };
  });
  const ready = rows.filter((x) => x.r.ready).length;
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <span className="type-meta">
        {ch.pipelineStatus === "writing" || ch.pipelineStatus === "rendering" || ch.pipelineStatus === "awaiting_input"
          ? ch.when
          : `collecting answers · ${ch.when}`}
      </span>
      <h2 className="type-h2">{ch.title}</h2>
      {ch.dmNote && (
        <HandNote ground="vellum" rotate={-2} className="-mt-0.5 mb-0.5 ml-1.5">
          {ch.dmNote}
        </HandNote>
      )}
      <section className="mt-1 flex flex-col gap-4 rounded-card bg-on-well p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-label font-semibold">Ready for the next chapter</span>
          <span className="type-meta">
            {ready} of {rows.length} ready
          </span>
        </div>
        {rows.map(({ p, r }) => {
          return (
            <Button
              key={p.id}
              look="bare"
              href={hrefOf(p.id)}
              aria-label={`${p.name}: ${r.status}`}
              className="grid grid-cols-[--spacing(8)_1fr] items-center gap-2.5"
            >
              <SealMark seal={seals[p.id]!} size={32} />
              <span className="flex flex-col gap-1.5">
                <span className="flex justify-between text-label">
                  <span className="font-medium">{p.name}</span>
                  <span className="font-mono text-tick" style={{ color: r.ready ? on.good : r.status === "needs voice" ? on.bad : on.dim }}>{r.status}</span>
                </span>
                <span className="grid grid-cols-3 gap-1">
                  {r.axes.map((v, i) => (
                    <span key={i} className="relative h-1 overflow-hidden rounded-bar bg-on-line">
                      <span className="absolute inset-y-0 left-0" style={{ width: `${Math.round(v * 100)}%`, background: voiceColor(p.hue, "vellum") }} />
                    </span>
                  ))}
                </span>
              </span>
            </Button>
          );
        })}
        <div aria-hidden className="-mt-2 grid grid-cols-[--spacing(8)_repeat(3,minmax(0,1fr))] gap-1 font-mono text-mini text-on-dim">
          <span />
          <span className="pl-2.5">sheet</span>
          <span>behavior</span>
          <span>voice</span>
        </div>
      </section>
    </div>
  );
}

export function SealedChapter({ ch }: { ch: ChapterView }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="type-meta">{ch.when}</span>
      <h2 className="type-h2 text-on-dim">{ch.title}</h2>
      {/* The one stain on this screen: blood, where the story turns dangerous. */}
      <SplatterStain seed="chapel" className="-top-14.5 -right-6 size-42.5" />
    </div>
  );
}
