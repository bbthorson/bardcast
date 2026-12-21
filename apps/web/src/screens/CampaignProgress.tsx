import { useAudioRecorder } from "@antiphony/capture-kit";
import { color, font, seal, shape, trail, voice, voiceColor, voiceHues, type Seal, type SpeakerSegment } from "@bardcast/brand";
import {
  PROCESSING_STATUSES,
  type PartyReadiness,
  type Player,
  type Prompt,
  type RollLogEntry,
  type ScriptLine,
} from "@bardcast/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  campaign,
  dm,
  party,
  readinessOf,
  type Beat,
  type ChapterView,
  type PartyMember,
  type Roll,
} from "../fixtures/gawain.js";
import { Die, EpisodeWave, HandNote, HexKey, PlayGlyph, SealMark, SplatterStain, Stop, styles } from "../ui.js";
import {
  fetchCampaignDetail,
  fetchCampaignPrompts,
  fetchPartyReadiness,
  submitPromptReplyApi,
  type CampaignDetail,
} from "../api.js";

const ABILITY_SHORT: Record<string, string> = {
  strength: "str",
  dexterity: "dex",
  constitution: "con",
  intelligence: "int",
  wisdom: "wis",
  charisma: "cha",
};

function segmentsFromScript(script: readonly ScriptLine[]): SpeakerSegment[] {
  const out: Array<[string, number]> = [];
  for (const line of script) {
    if (line.spoken === false) continue;
    const words = line.text.trim().split(/\s+/).filter(Boolean).length;
    const weight = Math.max(1, Math.min(8, Math.round(words / 12) || 1));
    const prev = out[out.length - 1];
    if (prev && prev[0] === line.speaker) {
      prev[1] = Math.min(12, prev[1] + weight);
    } else {
      out.push([line.speaker, weight]);
    }
  }
  return out;
}

function rollToDie(roll: RollLogEntry, index: number): Roll {
  const abilityShort = roll.ability ? (ABILITY_SHORT[roll.ability.toLowerCase()] ?? "chk") : "chk";
  const mod = roll.modifier >= 0 ? `+${roll.modifier}` : String(roll.modifier);
  const modeSuffix = roll.mode !== "normal" ? ` (${roll.mode})` : "";
  const detail = `d20 ${roll.d20}${mod} = ${roll.total} vs DC ${roll.dc}${modeSuffix}`;
  const rotate = (index % 2 === 0 ? -1 : 1) * (4 + (Math.abs(roll.seed) % 7));
  if (roll.outcome === "critical-success") {
    return { value: roll.d20, tone: "crit", label: "nat", rotate, detail };
  }
  if (roll.outcome === "critical-failure") {
    return { value: roll.d20, tone: "fail", label: "nat", rotate, detail };
  }
  return {
    value: roll.total,
    tone: roll.outcome === "success" ? "success" : "fail",
    label: abilityShort,
    rotate,
    detail,
  };
}

function formatBeatForParty(
  summary: string,
  partyList: readonly PartyMember[],
  fallbackSpeaker: string,
): { who: string; text: string } {
  for (const member of partyList) {
    const prefix = `${member.id}: `;
    if (summary.startsWith(prefix)) {
      return { who: member.id, text: `${member.shortName}: ${summary.slice(prefix.length)}` };
    }
  }
  return { who: fallbackSpeaker, text: summary };
}

/**
 * Campaign progress: the quest spine as a hand-drawn trail with a stop per
 * chapter. Told chapters carry a real episode player and the beats that
 * happened; the chapter being gathered shows who's ready to be heard across the
 * readiness gate's three axes.
 *
 * Connects to the orchestrator for live campaign state. Only the sample table
 * (`campaign.id`) falls back to the Sir Gawain fixture; a real campaign shows
 * what the orchestrator has, even when that is an empty party or no chapters.
 *
 * The candle rule: "Answer as <character>" on the DM's question is the single
 * lit action on this screen.
 */
const EMPTY_PROMPTS: Prompt[] = [];

export function CampaignProgress({
  campaignId,
  player,
  onOpenCharacter,
}: {
  campaignId?: string;
  player: Player;
  onOpenCharacter: (id: string) => void;
}) {
  const cId = campaignId || campaign.id;
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [loadedState, setLoadedState] = useState<{
    campaignData: CampaignDetail | null;
    prompts: Prompt[];
    readiness: PartyReadiness | null;
    load: "loading" | "ready" | "missing";
  }>({ campaignData: null, prompts: EMPTY_PROMPTS, readiness: null, load: "loading" });
  const isCurrent = loadedFor === cId;
  const campaignData = isCurrent ? loadedState.campaignData : null;
  const prompts = isCurrent ? loadedState.prompts : EMPTY_PROMPTS;
  const readiness = isCurrent ? loadedState.readiness : null;
  const load = isCurrent ? loadedState.load : "loading";
  const [answering, setAnswering] = useState(false);
  const [answeredBanner, setAnsweredBanner] = useState<string | null>(null);
  const isSample = !campaignId || campaignId === campaign.id;

  const loadCampaign = useCallback(async (targetId: string) => {
    const detail = await fetchCampaignDetail(targetId);
    if (!detail) {
      setLoadedFor(targetId);
      setLoadedState({ campaignData: null, prompts: [], readiness: null, load: "missing" });
      return;
    }
    setLoadedFor(targetId);
    setLoadedState((prev) => ({ ...prev, campaignData: detail, load: "ready" }));
    const charIds = detail.party.map((p) => p.id);
    const [promptList, ready] = await Promise.all([
      fetchCampaignPrompts(targetId),
      charIds.length > 0 ? fetchPartyReadiness(targetId, charIds) : Promise.resolve(null),
    ]);
    setLoadedState({ campaignData: detail, prompts: promptList, readiness: ready, load: "ready" });
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchCampaignDetail(cId).then(async (detail) => {
      if (cancelled) return;
      setAnswering(false);
      setAnsweredBanner(null);
      if (!detail) {
        setLoadedFor(cId);
        setLoadedState({ campaignData: null, prompts: [], readiness: null, load: "missing" });
        return;
      }
      setLoadedFor(cId);
      setLoadedState({ campaignData: detail, prompts: [], readiness: null, load: "ready" });
      const charIds = detail.party.map((p) => p.id);
      const [promptList, ready] = await Promise.all([
        fetchCampaignPrompts(cId),
        charIds.length > 0 ? fetchPartyReadiness(cId, charIds) : Promise.resolve(null),
      ]);
      if (!cancelled) {
        setLoadedState({ campaignData: detail, prompts: promptList, readiness: ready, load: "ready" });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [cId]);

  const partyList: PartyMember[] = useMemo(() => {
    if (!campaignData?.party || campaignData.party.length === 0) {
      return isSample ? party : [];
    }
    return campaignData.party.map((p, idx) => {
      const defaultFixture = party.find((fp) => fp.id === p.id);
      const r = readiness?.perCharacter[p.id];
      return {
        id: p.id,
        name: p.profile?.displayName || defaultFixture?.name || p.id,
        shortName: (p.profile?.displayName || defaultFixture?.shortName || p.id).split(" ")[0]!,
        handle: p.profile?.player
          ? `@${p.profile.player.replace(/^did:[^:]+:/, "").slice(0, 10)}`
          : defaultFixture?.handle || `@${p.id}`,
        hue: defaultFixture?.hue ?? voiceHues[idx % voiceHues.length]!,
        confidentTraits: r ? Math.round(r.sheet.progress * 5) : defaultFixture?.confidentTraits ?? 0,
        exemplars: r ? Math.round(r.behavior.progress * 8) : defaultFixture?.exemplars ?? 0,
        voice: r ? (r.voice.progress > 0 ? "ivc" : "unlinked") : defaultFixture?.voice ?? "unlinked",
      };
    });
  }, [campaignData, readiness, isSample]);

  const mySeat = useMemo(
    () => campaignData?.party.find((p) => p.player === player.did) ?? null,
    [campaignData, player.did],
  );

  const activePrompt = useMemo(() => {
    if (prompts.length > 0) {
      // Pick the newest prompt aimed at this player (or whole party), else newest overall.
      const sorted = [...prompts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const p =
        sorted.find(
          (pr) =>
            pr.audience.length === 0 ||
            pr.audience.some(
              (uri) => uri === `at://${player.did}` || (mySeat ? uri === `at://${mySeat.id}` : false),
            ),
        ) ?? sorted[0]!;
      const targetId = mySeat?.id || p.audience?.[0]?.replace(/^at:\/\//, "") || partyList[0]?.id || "gawain";
      return {
        to: targetId,
        asked: `asked ${new Date(p.createdAt).toLocaleDateString()}`,
        text: p.title + (p.scene ? ` — ${p.scene}` : ""),
        seconds: 30,
        intent: p.intent ?? ("story" as const),
        antiphonyPromptUri: p.antiphonyPromptUri,
      };
    }
    if (!isSample) return null;
    return {
      to: campaign.prompt.to,
      asked: campaign.prompt.asked,
      text: campaign.prompt.text,
      seconds: campaign.prompt.seconds,
      intent: "story" as const,
      antiphonyPromptUri: undefined as string | undefined,
    };
  }, [prompts, partyList, isSample, player.did, mySeat]);

  const chapterList: ChapterView[] = useMemo(() => {
    if (isSample && !campaignData?.chapters.length) return campaign.chapters;
    const romanNumerals = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
    const chapters: ChapterView[] = (campaignData?.chapters ?? []).map((ch, idx) => {
      const state: ChapterView["state"] =
        ch.status === "ready"
          ? "told"
          : PROCESSING_STATUSES.has(ch.status) || ch.status === "awaiting_input"
            ? "gathering"
            : "sealed";
      const when =
        ch.status === "ready"
          ? (ch.storyDate ?? "recorded")
          : PROCESSING_STATUSES.has(ch.status)
            ? ch.status === "writing"
              ? "writing chapter…"
              : "rendering voices…"
            : ch.status === "awaiting_input"
              ? "waiting on the table"
              : ch.status === "failed"
                ? "could not render"
                : (ch.storyDate ?? "drafting");
      const spokenWords = ch.script
        .filter((line) => line.spoken !== false)
        .reduce((sum, line) => sum + line.text.trim().split(/\s+/).filter(Boolean).length, 0);
      const minutes = ch.script.length > 0 ? Math.max(1, Math.round(spokenWords / 150)) : 1;
      const fallbackSpeaker = ch.script.find((l) => l.spoken !== false)?.speaker ?? "narrator";
      const beats: Beat[] = ch.beats.map((b, bi) => {
        const formatted = formatBeatForParty(b.summary, partyList, fallbackSpeaker);
        const roll = ch.rollLog[bi];
        return {
          who: formatted.who,
          text: formatted.text,
          ...(roll ? { roll: rollToDie(roll, bi) } : {}),
          ...(b.decisionNode ? { decisionNode: true } : {}),
        };
      });
      return {
        numeral: romanNumerals[idx] ?? String(ch.index),
        title: ch.title,
        state,
        when,
        minutes,
        segments: segmentsFromScript(ch.script),
        beats,
        script: ch.script,
        pipelineStatus: ch.status,
        played: 0,
        ...(ch.audioRef ? { audioRef: ch.audioRef } : {}),
      };
    });
    // The trail always ends at the chapter the party is gathering voices for,
    // so the readiness gate has somewhere to sit.
    if (partyList.length > 0 && !chapters.some((c) => c.state === "gathering")) {
      const n = chapters.length;
      chapters.push({
        numeral: romanNumerals[n] ?? String(n + 1),
        title: n === 0 ? "The first chapter" : "The next chapter",
        state: "gathering",
        when: "not yet told",
      });
    }
    return chapters;
  }, [campaignData, isSample, partyList]);

  const walkedRatio = useMemo(() => {
    const told = chapterList.filter((c) => c.state === "told").length;
    return chapterList.length > 0 ? told / chapterList.length : 0;
  }, [chapterList]);

  const title = campaignData?.campaign.title || (isSample ? campaign.title : "");
  const eyebrow = campaignData?.campaign.premise || (isSample ? campaign.eyebrow : "");
  const dmHandle = campaignData?.campaign.dm
    ? `@${campaignData.campaign.dm.replace(/^did:[^:]+:/, "").slice(0, 10)}`
    : dm.handle;
  const isDm = Boolean(campaignData && campaignData.campaign.dm === player.did);

  const seals = useMemo(
    () => Object.fromEntries(partyList.map((p) => [p.id, seal(p.id, { hue: p.hue, bars: 29 })])),
    [partyList],
  );
  const dmSeal = useMemo(() => seal(dm.seed, { bone: true, bars: 29 }), []);
  const path = useMemo(() => trail("trail", walkedRatio), [walkedRatio]);
  const asked = activePrompt ? partyList.find((p) => p.id === activePrompt.to) ?? partyList[0] : undefined;
  const liveCampaignId = campaignData?.id ?? campaignId ?? campaign.id;

  if (!isSample && load !== "ready") {
    return (
      <div style={styles.page}>
        <p style={styles.muted}>{load === "loading" ? "Setting out the table…" : "We couldn't find that campaign."}</p>
      </div>
    );
  }

  return (
    <div style={{ width: "100%", maxWidth: 480, margin: "0 auto" }}>
      <div style={{ padding: "8px 24px 0", display: "flex", flexDirection: "column", gap: 10 }}>
        <span style={styles.eyebrow}>{eyebrow}</span>
        <h1 style={{ ...styles.h1, fontSize: 32, margin: 0 }}>{title}</h1>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 4, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ display: "flex" }}>
              {partyList.map((p) => (
                <SealMark key={p.id} seal={seals[p.id]!} size={34} label={p.name} style={{ marginRight: -4 }} />
              ))}
            </div>
            <span style={{ fontSize: 14, color: color.chalkDim, marginLeft: 8 }}>
              {partyList.length} {partyList.length === 1 ? "player" : "players"} · DM <span style={{ fontFamily: font.mono }}>{dmHandle}</span>
            </span>
          </div>
          {isDm && (
            <a
              href={`/dm/?campaign=${encodeURIComponent(liveCampaignId)}`}
              style={{ ...styles.compact, textDecoration: "none", display: "inline-flex", alignItems: "center" }}
            >
              DM Console ›
            </a>
          )}
        </div>
      </div>

      {partyList.length === 0 && (
        <p style={{ ...styles.muted, margin: "22px 24px 0" }}>
          No one has joined yet. Once players take a seat, their readiness shows up here.
        </p>
      )}

      {/* The DM's question, set down a little crooked. */}
      {activePrompt && asked && (
        <section
          style={{
            ...styles.card,
            margin: "22px 16px 0",
            transform: answering ? "none" : "rotate(0.9deg)",
            boxShadow: "0 10px 24px rgba(0,0,0,0.35)",
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <SealMark seal={dmSeal} size={36} />
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{voice.promptNotification(asked.shortName)}</span>
              <span style={styles.meta}>{activePrompt.asked}</span>
            </div>
          </div>
          <p style={{ fontFamily: font.display, fontSize: 20, lineHeight: 1.35, margin: 0, textWrap: "pretty" }}>
            {activePrompt.text}
          </p>

          {answeredBanner && (
            <p style={{ color: color.moss, fontSize: 14, margin: 0 }}>{answeredBanner}</p>
          )}

          {answering ? (
            <InlinePromptRecorder
              campaignId={liveCampaignId}
              characterId={mySeat?.id ?? asked.id}
              characterName={asked.shortName}
              promptUri={activePrompt.antiphonyPromptUri}
              intent={activePrompt.intent}
              actingDid={player.did}
              onCancel={() => setAnswering(false)}
              onSent={() => {
                setAnswering(false);
                setAnsweredBanner("Sent. Your DM can sync replies and weave it into the next chapter.");
                void loadCampaign(liveCampaignId);
              }}
            />
          ) : (
            /* The one candle on this screen. */
            <button
              style={styles.candle}
              onClick={() => {
                setAnsweredBanner(null);
                setAnswering(true);
              }}
            >
              <span style={{ width: 12, height: 12, borderRadius: 999, background: color.felt }} />
              {voice.answerAs(asked.shortName)}
            </button>
          )}
        </section>
      )}

      <div style={{ padding: "34px 24px 44px", position: "relative" }}>
        <svg
          viewBox="0 0 20 1000"
          preserveAspectRatio="none"
          aria-hidden
          style={{ position: "absolute", left: 34, top: 44, width: 20, height: "calc(100% - 154px)", overflow: "visible" }}
        >
          <path d={path.full} stroke={color.feltWorn} strokeWidth={2} strokeDasharray="1 7" strokeLinecap="round" fill="none" vectorEffect="non-scaling-stroke" />
          <path d={path.walked} stroke={color.chalk} strokeWidth={2.2} strokeLinecap="round" fill="none" vectorEffect="non-scaling-stroke" />
        </svg>

        <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {chapterList.map((ch, i) => (
            <li key={ch.numeral} style={{ display: "grid", gridTemplateColumns: "40px 1fr", gap: 14, position: "relative", marginTop: i === 0 ? 0 : i === 1 ? 26 : 30 }}>
              <Stop numeral={ch.numeral} state={ch.state} />
              {ch.state === "told" ? (
                <ToldChapter ch={ch} partyList={partyList} />
              ) : ch.state === "gathering" ? (
                <GatheringChapter ch={ch} seals={seals} partyList={partyList} readiness={readiness} onOpenCharacter={onOpenCharacter} />
              ) : (
                <SealedChapter ch={ch} />
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function InlinePromptRecorder({
  campaignId,
  characterId,
  characterName,
  promptUri,
  intent,
  actingDid,
  onCancel,
  onSent,
}: {
  campaignId: string;
  characterId: string;
  characterName: string;
  promptUri?: string | undefined;
  intent: "sheet" | "behavior" | "voice" | "story";
  actingDid: string;
  onCancel: () => void;
  onSent: () => void;
}) {
  const { status, elapsedMs, start, stop, recording, reset, error, errorKind } = useAudioRecorder({
    maxDurationMs: 180_000,
  });
  const blob = recording?.blob;
  const previewUrl = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  useEffect(() => {
    if (!previewUrl) return;
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!promptUri) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <p style={{ ...styles.muted, margin: 0 }}>
          This is a sample prompt. Join or start a live campaign to record answers for your DM.
        </p>
        <button style={styles.secondary} onClick={onCancel}>Close</button>
      </div>
    );
  }

  async function send() {
    if (!blob || !promptUri || sending) return;
    setSending(true);
    setSendError(null);
    try {
      await submitPromptReplyApi(
        {
          campaignId,
          characterId,
          promptUri,
          intent,
          audio: blob,
          ...(note.trim() ? { text: note.trim() } : {}),
        },
        actingDid,
      );
      reset();
      onSent();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Could not send your reply.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, borderTop: `1px solid ${color.feltLine}`, paddingTop: 12 }}>
      {error && status === "error" && (
        <p style={{ color: color.hearthSoft, fontSize: 13, margin: 0 }}>
          {errorKind === "permission-denied"
            ? "Microphone access was denied. Allow microphone permissions in your browser to answer out loud."
            : error}
        </p>
      )}
      {sendError && <p style={{ color: color.hearthSoft, fontSize: 13, margin: 0 }}>{sendError}</p>}

      {status === "recording" ? (
        <button
          style={{ ...styles.candle, background: color.hearth, color: color.chalk }}
          onClick={stop}
        >
          Stop recording ({Math.floor(elapsedMs / 1000)}s)
        </button>
      ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button style={blob ? styles.secondary : styles.candle} onClick={start} disabled={sending}>
            {blob ? "Re-record" : `Record as ${characterName}`}
          </button>
          <button style={styles.quiet} onClick={() => { reset(); onCancel(); }} disabled={sending}>
            Cancel
          </button>
        </div>
      )}

      {blob && status !== "recording" && (
        <>
          {previewUrl && <audio controls src={previewUrl} style={{ width: "100%" }} />}
          <input
            type="text"
            placeholder="Optional short note / transcript hint…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={sending}
            style={styles.input}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <button style={styles.secondary} onClick={reset} disabled={sending}>
              Discard
            </button>
            <button style={styles.candle} onClick={() => void send()} disabled={sending}>
              {sending ? "Sending to table…" : "Send answer"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function ToldChapter({ ch, partyList }: { ch: ChapterView; partyList: PartyMember[] }) {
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
        .then(() => setPlaying(true))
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
        told · {ch.when} · {ch.minutes} min
      </span>
      <h2 style={{ ...styles.h2, margin: 0 }}>{ch.title}</h2>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <HexKey
          size={44}
          background={playing ? color.candle : color.feltLine}
          label={ch.audioRef ? (playing ? `Pause ${ch.title}` : `Play ${ch.title}`) : `${ch.title} (sample audio unavailable)`}
          {...(ch.audioRef ? { onClick: togglePlay } : {})}
        >
          {playing ? (
            <span style={{ fontFamily: font.mono, fontSize: 13, fontWeight: 700, color: color.felt }}>||</span>
          ) : (
            <PlayGlyph size={40} fill={ch.audioRef ? color.chalk : color.chalkDim} />
          )}
        </HexKey>
        <EpisodeWave
          seed={`ch${ch.numeral}`}
          bars={46}
          height={30}
          segments={ch.segments ?? []}
          played={progress}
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
        <details style={{ marginTop: 4 }}>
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
    </div>
  );
}

function GatheringChapter({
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
          : `gathering voices · ${ch.when}`}
      </span>
      <h2 style={{ ...styles.h2, margin: 0 }}>{ch.title}</h2>
      {ch.dmNote && (
        <HandNote ground="felt" rotate={-2} style={{ margin: "-2px 0 2px 6px" }}>
          {ch.dmNote}
        </HandNote>
      )}
      <section style={{ background: color.feltRaised, borderRadius: shape.radius.card, padding: 16, display: "flex", flexDirection: "column", gap: 16, marginTop: 4 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Who's ready to be heard</span>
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

function SealedChapter({ ch }: { ch: ChapterView }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={styles.meta}>{ch.when}</span>
      <h2 style={{ ...styles.h2, margin: 0, color: color.chalkDim }}>{ch.title}</h2>
      {/* The one stain on this screen: blood, where the story turns dangerous. */}
      <SplatterStain seed="chapel" style={{ right: -24, top: -58, width: 170, height: 170 }} />
    </div>
  );
}
