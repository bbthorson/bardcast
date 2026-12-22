import { ShareButton } from "@bardcast/app-kit";
import { color, font, shape, voiceColor, type Seal } from "@bardcast/brand";
import type { GroupMessage, PartyReadiness } from "@bardcast/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { readinessOf, type ChapterView, type PartyMember } from "../../fixtures/gawain.js";
import { Die, EpisodeWave, HandNote, HexKey, PlayGlyph, SealMark, SplatterStain, styles } from "../../ui.js";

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
      return member ? voiceColor(member.hue, "felt") : color.chalk;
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
    <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingBottom: 10, minWidth: 0 }}>
      <span style={styles.meta}>
        {isNew && <span style={{ color: color.moss }}>new · </span>}told · {ch.when} · {ch.minutes} min
      </span>
      <h2 style={{ ...styles.h2, margin: 0 }}>{ch.title}</h2>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {/* No audio, no button: the waveform still shows who speaks when. */}
        {ch.audioRef && (
          <HexKey size={44} background={playing ? color.candle : color.feltLine} label={playing ? `Pause ${ch.title}` : `Play ${ch.title}`} onClick={togglePlay}>
            {playing ? (
              <span style={{ fontFamily: font.mono, fontSize: 13, fontWeight: 700, color: color.felt }}>||</span>
            ) : (
              <PlayGlyph size={40} fill={color.chalk} />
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
      {playError && <p style={{ color: color.hearthSoft, fontSize: 13, margin: 0 }}>{playError}</p>}
      <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        {ch.beats?.map((b, bi) => {
          const who = partyList.find((p) => p.id === b.who);
          return (
            <li key={`${bi}-${b.text}`} style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.4, color: color.chalkDim }}>
              <span style={{ flex: "none", width: 6, height: 6, borderRadius: 999, background: who ? voiceColor(who.hue) : color.chalk, marginTop: 7 }} />
              <span style={{ flex: 1, minWidth: 0 }}>
                {b.text}
                {b.decisionNode && (
                  <span style={{ ...styles.meta, marginLeft: 8, padding: "1px 5px", border: `1px solid ${color.feltWorn}`, borderRadius: shape.radius.chip, fontSize: 10 }}>
                    decision
                  </span>
                )}
              </span>
              {b.roll && <Die {...b.roll} />}
            </li>
          );
        })}
      </ul>
      {ch.script && ch.script.length > 0 && (
        <details
          style={{ marginTop: 4 }}
          onToggle={(e) => {
            // With nothing to play, reading it is how you catch up.
            if (e.currentTarget.open && !ch.audioRef && isNew) onStart();
          }}
        >
          <summary style={{ ...styles.meta, cursor: "pointer" }}>
            Read script ({ch.script.length} {ch.script.length === 1 ? "line" : "lines"})
          </summary>
          <div style={{ marginTop: 8, padding: 12, borderRadius: shape.radius.well, background: color.feltRaised, border: `1px solid ${color.feltLine}`, display: "flex", flexDirection: "column", gap: 8, fontSize: 13, lineHeight: 1.45 }}>
            {ch.script.map((line, li) =>
              line.spoken === false ? (
                <div key={li} style={{ ...styles.meta, fontStyle: "italic", borderTop: li > 0 ? `1px solid ${color.feltLine}` : undefined, paddingTop: li > 0 ? 8 : 0 }}>
                  {line.text}
                </div>
              ) : (
                <div key={li}>
                  <span style={{ fontWeight: 600, color: colorOfSpeaker(line.speaker) }}>
                    {labelOfSpeaker(line.speaker)}:
                  </span>{" "}
                  {line.direction && (
                    <span style={{ color: color.chalkDim, fontStyle: "italic", marginRight: 4 }}>
                      [{line.direction}]
                    </span>
                  )}
                  <span style={{ color: color.chalkDim }}>{line.text}</span>
                </div>
              ),
            )}
          </div>
        </details>
      )}
      {share && <ShareButton message={share} buttonStyle={styles.compact} />}
    </div>
  );
}

export function GatheringChapter({
  ch,
  seals,
  partyList,
  readiness,
  onOpenCharacter,
}: {
  ch: ChapterView;
  seals: Record<string, Seal>;
  partyList: PartyMember[];
  readiness: PartyReadiness | null;
  onOpenCharacter: (id: string) => void;
}) {
  const rows = partyList.map((p) => {
    const live = readiness?.perCharacter[p.id];
    if (live) {
      const status = live.ready
        ? "ready"
        : live.nextFocus === "voice"
          ? "needs voice"
          : live.nextFocus
            ? live[live.nextFocus].detail || live.nextFocus
            : "gathering";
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
    <div style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
      <span style={styles.meta}>
        {ch.pipelineStatus === "writing" || ch.pipelineStatus === "rendering" || ch.pipelineStatus === "awaiting_input"
          ? ch.when
          : `collecting answers · ${ch.when}`}
      </span>
      <h2 style={{ ...styles.h2, margin: 0 }}>{ch.title}</h2>
      {ch.dmNote && (
        <HandNote ground="felt" rotate={-2} style={{ margin: "-2px 0 2px 6px" }}>
          {ch.dmNote}
        </HandNote>
      )}
      <section style={{ background: color.feltRaised, borderRadius: shape.radius.card, padding: 16, display: "flex", flexDirection: "column", gap: 16, marginTop: 4 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Ready for the next chapter</span>
          <span style={styles.meta}>
            {ready} of {rows.length} ready
          </span>
        </div>
        {rows.map(({ p, r }) => {
          return (
            <button
              key={p.id}
              onClick={() => onOpenCharacter(p.id)}
              aria-label={`${p.name}: ${r.status}`}
              style={{ display: "grid", gridTemplateColumns: "32px 1fr", gap: 10, alignItems: "center", background: "transparent", border: "none", padding: 0, color: "inherit", font: "inherit", textAlign: "left", cursor: "pointer" }}
            >
              <SealMark seal={seals[p.id]!} size={32} />
              <span style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
                  <span style={{ fontWeight: 500 }}>{p.name}</span>
                  <span style={{ fontFamily: font.mono, fontSize: 11, color: r.ready ? color.moss : r.status === "needs voice" ? color.hearthSoft : color.chalkDim }}>{r.status}</span>
                </span>
                <span style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 4 }}>
                  {r.axes.map((v, i) => (
                    <span key={i} style={{ height: 4, borderRadius: 2, background: color.feltLine, position: "relative", overflow: "hidden" }}>
                      <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${Math.round(v * 100)}%`, background: voiceColor(p.hue) }} />
                    </span>
                  ))}
                </span>
              </span>
            </button>
          );
        })}
        <div aria-hidden style={{ display: "grid", gridTemplateColumns: "32px repeat(3, minmax(0, 1fr))", gap: 4, fontFamily: font.mono, fontSize: 10, color: color.chalkDim, marginTop: -8 }}>
          <span />
          <span style={{ paddingLeft: 10 }}>sheet</span>
          <span>behavior</span>
          <span>voice</span>
        </div>
      </section>
    </div>
  );
}

export function SealedChapter({ ch }: { ch: ChapterView }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={styles.meta}>{ch.when}</span>
      <h2 style={{ ...styles.h2, margin: 0, color: color.chalkDim }}>{ch.title}</h2>
      {/* The one stain on this screen: blood, where the story turns dangerous. */}
      <SplatterStain seed="chapel" style={{ right: -24, top: -58, width: 170, height: 170 }} />
    </div>
  );
}
