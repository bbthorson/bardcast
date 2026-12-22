import { HearAnswers, ShareButton } from "@bardcast/app-kit";
import { color, font, trail, voice, voiceHues, type SpeakerSegment } from "@bardcast/brand";
import {
  PROCESSING_STATUSES,
  episodeMessage,
  questionKey,
  questionMessage,
  placeTemplate,
  type PartyReadiness,
  type PlaceForPlayer,
  type Player,
  type PromptWithAnswers,
  type RollLogEntry,
  type RpgActorSpriteView,
  type ScriptLine,
} from "@bardcast/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchAnswers,
  fetchCampaignDetail,
  fetchCampaignPrompts,
  fetchPartyReadiness,
  fetchMyRpgActor,
  fetchPlace,
  submitPromptReplyApi,
  type CampaignDetail,
} from "../api.js";
import { AnswerStatus, Secrets } from "../components/campaign/Answers.js";
import { InlineRecorder } from "../components/campaign/InlineRecorder.js";
import { ToldChapter, GatheringChapter, SealedChapter } from "../components/campaign/chapters.js";
import { PlaceScene, type SceneCharacter } from "../components/place/PlaceScene.js";
import { campaign, dm, party, type Beat, type ChapterView, type PartyMember, type Roll } from "../fixtures/gawain.js";
import { imprintFrom, playerSeal, type MySeal } from "../seal.js";
import { answersOf, isAnswered, myQuestions, promptIsFor, toldSince } from "../tables.js";
import { CrookedCard, LoadFailed, SealMark, Stop, styles } from "../ui.js";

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
const EMPTY_PROMPTS: PromptWithAnswers[] = [];

export function CampaignProgress({
  campaignId,
  player,
  sent,
  onAnswered,
  mySeal,
  heard,
  onHeard,
  episode,
  question,
  onOpenCharacter,
}: {
  campaignId?: string;
  player: Player;
  /** Questions answered since the page loaded, by their Antiphony uri. */
  sent: ReadonlySet<string>;
  onAnswered: (promptUri: string) => void;
  mySeal: MySeal;
  /** The last chapter played here since the page loaded; 0 for none. */
  heard: number;
  onHeard: (campaignId: string, chapter: number) => void;
  /** Came for this chapter (from an alert, or Up next): go straight to it. */
  episode: number | undefined;
  /** Came for this question (`questionKey`): ask it before any newer one. */
  question: string | undefined;
  onOpenCharacter: (id: string) => void;
}) {
  const cId = campaignId || campaign.id;
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [loadedState, setLoadedState] = useState<{
    campaignData: CampaignDetail | null;
    prompts: PromptWithAnswers[];
    readiness: PartyReadiness | null;
    place: PlaceForPlayer | null;
    load: "loading" | "ready" | "missing" | "failed";
  }>({ campaignData: null, prompts: EMPTY_PROMPTS, readiness: null, place: null, load: "loading" });
  const isCurrent = loadedFor === cId;
  const campaignData = isCurrent ? loadedState.campaignData : null;
  const prompts = isCurrent ? loadedState.prompts : EMPTY_PROMPTS;
  const readiness = isCurrent ? loadedState.readiness : null;
  const place = isCurrent ? loadedState.place : null;
  const load = isCurrent ? loadedState.load : "loading";
  const [answering, setAnswering] = useState(false);
  // The question just answered stays up, finished, until the player moves on.
  const [sealPressed, setSealPressed] = useState(false);
  /**
   * Someone's first answer to the whole party also presses their seal. Only those: a
   * mark everyone sees is never made from something said in private.
   */
  const pressSeal = async (audio: Blob) => {
    const imprint = await imprintFrom(audio);
    if (!imprint) return;
    await mySeal.press(imprint);
    setSealPressed(true);
  };
  const [justSent, setJustSent] = useState<string | null>(null);
  /** The question at the spot they went over to. */
  const [picked, setPicked] = useState<string | null>(null);
  // Telling a secret borrows the candle from the DM's question, so only one is ever open.
  const [telling, setTelling] = useState(false);
  const isSample = !campaignId || campaignId === campaign.id;

  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  // A reload keeps what's on screen (a sent answer refreshes in place) until the new state is in.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const detail = await fetchCampaignDetail(cId);
      if (!detail) return { campaignData: null, prompts: [], readiness: null, place: null, load: "missing" as const };
      const charIds = detail.party.map((p) => p.id);
      const [promptList, ready, open] = await Promise.all([
        fetchCampaignPrompts(cId),
        charIds.length > 0 ? fetchPartyReadiness(cId, charIds) : Promise.resolve(null),
        // The questions are all listed anyway, so the page works without the room. The DM's side of it is in the console.
        detail.campaign.dm === player.did ? null : fetchPlace(cId).catch(() => null),
      ]);
      return { campaignData: detail, prompts: promptList, readiness: ready, place: open, load: "ready" as const };
    })()
      .catch(() => null)
      .then((next) => {
        if (cancelled) return;
        setLoadedFor(cId);
        setLoadedState((prev) => next ?? (prev.load === "ready" && prev.campaignData?.id === cId ? prev : { campaignData: null, prompts: [], readiness: null, place: null, load: "failed" }));
      });
    return () => {
      cancelled = true;
    };
  }, [cId, attempt, player.did]);

  // Their own rpg.actor sprite walks the room if they have one; otherwise a drawn figure does.
  const [mySprite, setMySprite] = useState<RpgActorSpriteView>();
  const inRoom = place !== null;
  useEffect(() => {
    if (!inRoom) return;
    let cancelled = false;
    fetchMyRpgActor(player.did).then(
      ({ actor }) => {
        if (!cancelled) setMySprite(actor?.sprite);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [inRoom, player.did]);

  const arrivedFor = useRef<number | null>(null);
  useEffect(() => {
    if (load !== "ready" || !episode || arrivedFor.current === episode) return;
    arrivedFor.current = episode;
    document.getElementById(`chapter-${episode}`)?.scrollIntoView();
  }, [load, episode]);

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
        player: p.player,
        // Theirs may have been pressed since this campaign loaded.
        imprint: p.player === player.did ? (mySeal.imprint ?? p.imprint ?? null) : (p.imprint ?? null),
        hue: defaultFixture?.hue ?? voiceHues[idx % voiceHues.length]!,
        confidentTraits: defaultFixture?.confidentTraits ?? 0,
        exemplars: defaultFixture?.exemplars ?? 0,
        voice: r ? (r.voice.progress > 0 ? "ivc" : "unlinked") : defaultFixture?.voice ?? "unlinked",
      };
    });
  }, [campaignData, readiness, isSample, player.did, mySeal.imprint]);

  const mySeat = useMemo(
    () => campaignData?.party.find((p) => p.player === player.did) ?? null,
    [campaignData, player.did],
  );

  const isDm = Boolean(campaignData && campaignData.campaign.dm === player.did);

  /**
   * The question on the table. A player sees the newest one still waiting on
   * them, and can answer it as their own character; once they have, it says so
   * and who the party is waiting on. A DM sees what they last asked and who has
   * answered, with nothing to press: only the character's own player can answer. Nobody is shown a question meant for someone else.
   */
  const activePrompt = useMemo(() => {
    const sorted = [...prompts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const { ask, answered } = mySeat
      ? myQuestions({ prompts, chapters: campaignData?.chapters ?? [] }, player.did, mySeat.id, sent)
      : { ask: [], answered: null };
    const finished = sorted.find((p) => justSent !== null && p.antiphonyPromptUri === justSent);
    const wentTo = mySeat ? sorted.find((p) => picked !== null && p.antiphonyPromptUri === picked) : undefined;
    // Once it's answered, or if it was never theirs, the link has done its job.
    const cameFor = question ? ask.find((p) => questionKey(p) === question) : undefined;
    const forMe = finished ?? wentTo ?? cameFor ?? ask[0] ?? (isDm ? undefined : answered) ?? undefined;
    const p = forMe ?? (isDm ? sorted[0] : undefined);
    if (p) {
      const nameOf = (id: string) => partyList.find((m) => m.id === id)?.shortName;
      const asked = p.audience.map((uri) => nameOf(uri.replace(/^at:\/\//, ""))).filter(Boolean);
      const me = forMe && mySeat ? { id: mySeat.id, name: nameOf(mySeat.id) ?? "you" } : null;
      const done = Boolean(me && (finished || !ask.length || (p === wentTo && isAnswered(p, me.id, sent))));
      const answers = toldSince(p, campaignData?.chapters ?? []) ? undefined : answersOf(p, mySeat?.id ?? null, sent);
      return {
        done,
        more: done ? ask.length : 0,
        answers,
        heading: me && done ? `You answered as ${me.name}.` : me ? voice.promptNotification(me.name) : `You asked ${asked.length > 0 ? asked.join(" and ") : "the party"}`,
        asked: `asked ${new Date(p.createdAt).toLocaleDateString()}`,
        text: p.title,
        scene: p.scene,
        intent: p.intent ?? ("story" as const),
        antiphonyPromptUri: p.antiphonyPromptUri,
        heardBy: p.heardBy,
        // What there is to listen to: everyone's if it was asked in the open (or you're the DM), otherwise your own.
        hear: !answers || answers.answered.length === 0 ? null : isDm || p.heardBy === "party" ? "Hear the answers" : done ? "Hear your answer" : null,
        answerAs: me,
        // While someone still has to answer, the DM can nudge them where they already talk.
        share: isDm && campaignData && answers?.waiting.length ? questionMessage(campaignData.id, campaignData.campaign.title, p) : null,
      };
    }
    // The sample table's own question, only when there's no real one.
    if (!isSample || prompts.length > 0) return null;
    const sampleName = partyList.find((m) => m.id === campaign.prompt.to)?.shortName ?? "Gawain";
    return {
      done: false,
      more: 0,
      answers: undefined,
      heading: voice.promptNotification(sampleName),
      asked: campaign.prompt.asked,
      text: campaign.prompt.text,
      scene: undefined,
      intent: "story" as const,
      antiphonyPromptUri: undefined,
      heardBy: undefined,
      hear: null,
      share: null,
      answerAs: { id: campaign.prompt.to, name: sampleName },
    };
  }, [prompts, partyList, isSample, isDm, player.did, mySeat, campaignData, sent, justSent, picked, question]);

  /** Questions put to someone else in the open, once there's something to hear. The DM has these in the console. */
  const overheard = useMemo(
    () =>
      isDm
        ? []
        : prompts
            .filter((p) => p.heardBy === "party" && p.antiphonyPromptUri && p.answers?.answered.length && !promptIsFor(p, player.did, mySeat?.id) && !toldSince(p, campaignData?.chapters ?? []))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [prompts, isDm, player.did, mySeat, campaignData],
  );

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
              : "recording the voices…"
            : ch.status === "script_ready"
              ? "script ready"
              : ch.status === "awaiting_input"
                ? "waiting on the party"
                : ch.status === "failed"
                  ? "didn't finish"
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
        index: ch.index,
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

  const seals = useMemo(
    () => Object.fromEntries(partyList.map((p) => [p.id, playerSeal(p.player ?? p.id, p.imprint, { hue: p.hue, bars: 29 })])),
    [partyList],
  );
  const dmDid = campaignData?.campaign.dm;
  const dmImprint = (dmDid === player.did ? mySeal.imprint : null) ?? campaignData?.dmImprint;
  const dmSeal = useMemo(() => playerSeal(dmDid ?? dm.seed, dmImprint, { bone: true, bars: 29 }), [dmDid, dmImprint]);
  const path = useMemo(() => trail("trail", walkedRatio), [walkedRatio]);
  const answerAs = activePrompt?.answerAs ?? null;

  /** The place the party is in: who's there, and a marker for each spot with something for this player. */
  const room = useMemo(() => {
    if (!place || !mySeat) return null;
    const byUri = new Map(prompts.map((p) => [p.antiphonyPromptUri, p]));
    const moments = place.moments.flatMap((m) => {
      const prompt = byUri.get(m.promptUri);
      return prompt ? [{ ...m, done: isAnswered(prompt, mySeat.id, sent) }] : [];
    });
    const left = moments.filter((m) => !m.done).length;
    const characters: SceneCharacter[] = partyList.map((p) => ({
      id: p.id,
      name: p.shortName,
      hue: p.hue,
      isMe: p.id === mySeat.id,
      // TODO(bardcast): everyone else's rpg.actor sprite, once the campaign detail carries them.
      sprite: p.id === mySeat.id ? mySprite : undefined,
    }));
    return {
      template: place.template,
      name: place.name,
      moments,
      characters,
      markers: [...new Set(moments.map((m) => m.spot))].map((spot) => {
        const here = moments.filter((m) => m.spot === spot);
        return { spot, done: here.every((m) => m.done), selected: here.some((m) => m.promptUri === activePrompt?.antiphonyPromptUri) };
      }),
      line: moments.length === 0 ? "Nothing for you here yet." : left === 0 ? "You've done everything here for now." : left === 1 ? "One thing left for you to do here." : `${left} things to do here. Tap one to go over.`,
    };
  }, [place, mySeat, prompts, sent, partyList, mySprite, activePrompt]);

  /** Go over to a spot: whatever's still unanswered there first. Tapping it again shows the next thing there. */
  const goTo = (spot: string) => {
    const here = room?.moments.filter((m) => m.spot === spot) ?? [];
    const open = here.filter((m) => !m.done);
    const among = open.length > 0 ? open : here;
    const next = among[(among.findIndex((m) => m.promptUri === activePrompt?.antiphonyPromptUri) + 1) % among.length];
    if (!next) return;
    setJustSent(null);
    setPicked(next.promptUri);
  };
  const spotOf = room?.moments.find((m) => m.promptUri === activePrompt?.antiphonyPromptUri)?.spot;
  const whereAsked = room && spotOf ? placeTemplate(room.template).spots.find((s) => s.id === spotOf)?.label : undefined;
  const liveCampaignId = campaignData?.id ?? campaignId ?? campaign.id;

  if (!isSample && load !== "ready") {
    return (
      <div style={styles.page}>
        {load === "failed" ? (
          <LoadFailed
            what="this campaign"
            onRetry={() => {
              setLoadedFor(null);
              reload();
            }}
          />
        ) : (
          <p style={styles.muted}>{load === "loading" ? "Loading campaign…" : "We couldn't find that campaign, or you're not in it. If you should be, ask your DM for an invite link."}</p>
        )}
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
              DM console ›
            </a>
          )}
        </div>
      </div>

      {partyList.length === 0 && (
        <p style={{ ...styles.muted, margin: "22px 24px 0" }}>
          No one has joined yet. Your players will show up here once they do.
        </p>
      )}

      {room && (
        <section aria-label={room.name} style={{ marginTop: 18 }}>
          <PlaceScene template={room.template} characters={room.characters} markers={room.markers} onPick={goTo} disabled={answering || telling} />
          <div style={{ padding: "12px 24px 0", display: "flex", flexDirection: "column", gap: 2 }}>
            <h2 style={{ ...styles.h2, margin: 0 }}>{room.name}</h2>
            <p style={{ ...styles.muted, margin: 0 }}>{room.line}</p>
          </div>
        </section>
      )}

      {/* The DM's question, on paper set down a little crooked. */}
      {activePrompt && (
        <CrookedCard
          tilt={1.2}
          paper={{ background: color.feltRaised, boxShadow: "0 10px 24px rgba(0,0,0,0.35)" }}
          style={{
            margin: "22px 16px 0",
            padding: 20,
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <SealMark seal={dmSeal} size={36} />
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{whereAsked && !activePrompt.done ? whereAsked : activePrompt.heading}</span>
              <span style={styles.meta}>{whereAsked && activePrompt.done ? whereAsked.toLowerCase() : activePrompt.asked}</span>
            </div>
          </div>
          {/* In a place, you find something before you're asked about it. */}
          {whereAsked && activePrompt.scene && <p style={{ ...styles.muted, margin: 0 }}>{activePrompt.scene}</p>}
          <p style={{ fontFamily: font.display, fontSize: 20, lineHeight: 1.35, margin: 0, textWrap: "pretty" }}>
            {activePrompt.text}
          </p>
          {!whereAsked && activePrompt.scene && <p style={{ ...styles.muted, margin: 0 }}>{activePrompt.scene}</p>}

          {(activePrompt.done || !answerAs) && !answering && (
            <AnswerStatus answers={activePrompt.answers} mine={activePrompt.done} seals={seals} partyList={partyList} />
          )}

          {sealPressed && activePrompt.done && !answering && mySeat && seals[mySeat.id] && (
            <div role="status" style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <SealMark seal={seals[mySeat.id]!} size={64} />
              <p style={{ ...styles.muted, fontSize: 14, margin: 0 }}>
                That answer pressed your seal: the shape of your voice, and nothing you said. You can make a new one under You.
              </p>
            </div>
          )}

          {!answering && activePrompt.hear && activePrompt.antiphonyPromptUri && (
            <HearAnswers key={activePrompt.antiphonyPromptUri} label={activePrompt.hear} load={() => fetchAnswers(liveCampaignId, activePrompt.antiphonyPromptUri!)} nameOf={(id) => partyList.find((p) => p.id === id)?.shortName} buttonStyle={styles.compact} />
          )}

          {activePrompt.share && !answering && <ShareButton key={activePrompt.share.path} message={activePrompt.share} buttonStyle={styles.compact} />}

          {/* Said before recording, not after: who will hear this. */}
          {answerAs && activePrompt.heardBy && (answering || !activePrompt.done) && (
            <p style={{ ...styles.muted, fontSize: 14, margin: 0 }}>
              {activePrompt.heardBy === "party" ? "Your whole party will be able to hear your answer." : "Only your DM will hear your answer."}
            </p>
          )}

          {!answerAs ? null : answering ? (
            <InlineRecorder
              label={`Record as ${answerAs.name}`}
              sendLabel="Send answer"
              withNote
              submit={
                activePrompt.antiphonyPromptUri
                  ? async (audio, note) => {
                      await submitPromptReplyApi(
                        {
                          campaignId: liveCampaignId,
                          characterId: answerAs.id,
                          promptUri: activePrompt.antiphonyPromptUri!,
                          intent: activePrompt.intent,
                          audio,
                          ...(note ? { text: note } : {}),
                        },
                        player.did,
                      );
                      if (activePrompt.heardBy === "party" && mySeal.imprint === null) void pressSeal(audio).catch(() => undefined);
                    }
                  : null
              }
              onCancel={() => setAnswering(false)}
              onSent={() => {
                setAnswering(false);
                if (activePrompt.antiphonyPromptUri) {
                  setJustSent(activePrompt.antiphonyPromptUri);
                  onAnswered(activePrompt.antiphonyPromptUri);
                }
                reload();
              }}
            />
          ) : activePrompt.done ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {activePrompt.more > 0 && (
                <button style={telling ? styles.secondary : styles.candle} onClick={() => { setJustSent(null); setPicked(null); }}>
                  {activePrompt.more === 1 ? "One more question" : `${activePrompt.more} more questions`}
                </button>
              )}
              <button style={{ ...styles.quiet, marginLeft: activePrompt.more > 0 ? 0 : -10 }} onClick={() => { setTelling(false); setAnswering(true); }}>
                Record another answer
              </button>
            </div>
          ) : (
            /* The one candle on this screen. */
            <button
              style={telling ? styles.secondary : styles.candle}
              onClick={() => { setTelling(false); setAnswering(true); }}
            >
              <span style={{ width: 12, height: 12, borderRadius: 999, background: telling ? color.chalk : color.felt }} />
              {voice.answerAs(answerAs.name)}
            </button>
          )}
        </CrookedCard>
      )}

      {overheard.length > 0 && (
        <section style={{ margin: "26px 24px 0", display: "flex", flexDirection: "column", gap: 16 }}>
          <h2 style={{ ...styles.h2, margin: 0 }}>Said in front of everyone</h2>
          {overheard.map((p) => (
            <div key={p.antiphonyPromptUri} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
              <span style={styles.meta}>
                {p.answers!.answered.map((id) => partyList.find((m) => m.id === id)?.shortName ?? "a new player").join(" and ")} answered
              </span>
              <p style={{ fontFamily: font.display, fontSize: 17, lineHeight: 1.35, margin: 0 }}>{p.title}</p>
              <HearAnswers label="Hear the answer" load={() => fetchAnswers(liveCampaignId, p.antiphonyPromptUri!)} nameOf={(id) => partyList.find((p) => p.id === id)?.shortName} buttonStyle={styles.compact} />
            </div>
          ))}
        </section>
      )}

      {(isDm || mySeat) && (
        <Secrets
          key={liveCampaignId}
          campaignId={liveCampaignId}
          isDm={isDm}
          partyList={partyList}
          telling={telling}
          onTelling={(on) => {
            if (on) setAnswering(false);
            setTelling(on);
          }}
        />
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
            <li key={ch.numeral} id={ch.index ? `chapter-${ch.index}` : undefined} style={{ scrollMarginTop: 24, display: "grid", gridTemplateColumns: "40px 1fr", gap: 14, position: "relative", marginTop: i === 0 ? 0 : i === 1 ? 26 : 30 }}>
              <Stop numeral={ch.numeral} state={ch.state} />
              {ch.state === "told" ? (
                <ToldChapter
                  ch={ch}
                  partyList={partyList}
                  share={campaignData && ch.index !== undefined ? episodeMessage(campaignData.id, campaignData.campaign.title, { index: ch.index, title: ch.title }) : null}
                  isNew={!isDm && ch.index !== undefined && campaignData !== null && ch.index > Math.max(heard, campaignData.heardThrough ?? 0)}
                  onStart={() => {
                    if (ch.index !== undefined && campaignData) onHeard(campaignData.id, ch.index);
                  }}
                />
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
