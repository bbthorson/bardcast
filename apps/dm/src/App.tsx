import { color, font, shape } from "@bardcast/brand";
import { episodeMessage, questionMessage, type GroupMessage } from "@bardcast/domain";
import type {
  CharacterReadiness,
  PartyReadiness,
  Prompt,
  PromptAnswer,
  PromptWithAnswers,
  Chapter,
  ReadinessThresholds,
  ScriptLine,
} from "@bardcast/domain";
import { useEffect, useState, useCallback, useMemo } from "react";
import {
  fetchSession,
  fetchCampaigns,
  fetchCampaignDetail,
  fetchReadiness,
  fetchAnswers,
  fetchPrompts,
  fetchSecrets,
  fetchSuggestedPrompts,
  createInviteApi,
  syncCampaignApi,
  publishPromptApi,
  draftChapterScriptApi,
  updateChapterScriptApi,
  renderChapterAudioApi,
  type DmSession,
  type CampaignSummary,
  type CampaignDetail,
  type PromptSuggestion,
} from "./api.js";

const CHAPTER_STATUS: Record<Chapter["status"], string> = {
  drafting: "draft",
  writing: "being written",
  script_ready: "script ready",
  rendering: "recording voices",
  awaiting_input: "waiting on the party",
  ready: "ready",
  failed: "didn't finish",
};

const INTENT: Record<Prompt["intent"], string> = {
  story: "story",
  sheet: "character traits",
  behavior: "how they act",
  voice: "voice sample",
};

/** The longest chapter note the server takes. */
const MAX_NOTE = 2000;

const PLAYTEST_THRESHOLDS: ReadinessThresholds = {
  minConfidentTraits: 0,
  minTraitConfidence: 60,
  minBehaviorExemplars: 1,
  requireVoice: true,
};

/** Sends a link to wherever the party already talks: the device's own share sheet, or the clipboard without one. */
function ShareButton({ message }: { message: GroupMessage }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const url = window.location.origin + message.path;
  const canShare = typeof navigator.share === "function";

  async function share() {
    if (canShare) {
      try {
        await navigator.share({ text: message.text, url });
        return;
      } catch (err) {
        // They closed the share sheet.
        if ((err as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${message.text}\n${url}`);
      setState("copied");
    } catch {
      setState("manual");
    }
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
      <button style={styles.btnSmall} onClick={() => void share()}>
        {canShare ? "Share to your group" : "Copy for your group chat"}
      </button>
      {state !== "idle" && (
        <span role="status" style={{ ...styles.muted, fontSize: "0.8rem", overflowWrap: "anywhere" }}>
          {state === "copied" ? "Copied. Paste it in your chat." : `Copy this link into your chat: ${url}`}
        </span>
      )}
    </div>
  );
}

/** Opens the recorded answers to a question. Their links expire within the hour, so they're fetched on each opening. */
function HearAnswers({ label, load, nameById, onUse }: {
  label: string;
  load: () => Promise<PromptAnswer[]>;
  nameById: Record<string, string>;
  /** Offered on recordings with a transcript: put these words in the chapter note. */
  onUse?: (name: string, words: string) => void;
}) {
  const [state, setState] = useState<"closed" | "loading" | "failed" | PromptAnswer[]>("closed");
  const open = Array.isArray(state);

  async function toggle() {
    if (open) return setState("closed");
    setState("loading");
    setState(await load().catch(() => "failed" as const));
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10, marginTop: 10 }}>
      <button type="button" style={styles.btnSecondary} aria-expanded={open} disabled={state === "loading"} onClick={() => void toggle()}>
        {open ? "Close" : state === "loading" ? "Loading…" : label}
      </button>
      {state === "failed" && <p role="alert" style={{ color: color.hearthSoft, fontSize: "0.85rem", margin: 0 }}>We couldn't load that. Try again.</p>}
      {open && state.length === 0 && <p style={{ ...styles.muted, fontSize: "0.85rem", margin: 0 }}>No answers yet.</p>}
      {open &&
        state.map((a) => {
          const name = nameById[a.characterId] ?? "A new player";
          return (
            <figure key={a.replyUri} style={{ margin: 0, width: "100%", display: "flex", flexDirection: "column", gap: 4 }}>
              <figcaption style={{ fontSize: "0.85rem", fontWeight: 600 }}>{name}</figcaption>
              {a.audioUrl && <audio controls preload="none" src={a.audioUrl} aria-label={`${name}'s answer`} style={{ width: "100%" }} />}
              {a.transcript && <blockquote style={{ ...styles.muted, fontSize: "0.85rem", margin: 0 }}>“{a.transcript}”</blockquote>}
              {onUse && a.transcript && (
                <button type="button" style={{ ...styles.btnSecondary, alignSelf: "flex-start", marginTop: 4 }} onClick={() => onUse(name, a.transcript!)}>
                  Add to the chapter note
                </button>
              )}
            </figure>
          );
        })}
    </div>
  );
}

/**
 * DM console: gives the DM full control over their table:
 * 1. Same-origin AT-Proto session check (shares cookie with apps/web).
 * 2. Campaign selection, invite code minting, reply syncing, and party readiness gate.
 * 3. Prompt station with loop-suggested prompts and prompt publishing.
 * 4. Chapter generation when the party is ready, with R2 audio playback and script viewing.
 *
 * Adheres strictly to the Felt & Vellum brand design and the Candle Rule.
 */
export function App() {
  const initialCampaign = useMemo(
    () => new URLSearchParams(window.location.search).get("campaign") ?? "",
    [],
  );

  const [session, setSession] = useState<DmSession | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(initialCampaign);
  const [campaignDetail, setCampaignDetail] = useState<CampaignDetail | null>(null);
  const [readiness, setReadiness] = useState<PartyReadiness | null>(null);
  const [prompts, setPrompts] = useState<PromptWithAnswers[]>([]);
  const [suggestions, setSuggestions] = useState<PromptSuggestion[]>([]);
  /** Null when they couldn't be read, which isn't the same as none. */
  const [secrets, setSecrets] = useState<PromptAnswer[] | null>([]);
  const [status, setStatus] = useState<string>("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isLoadingStoryPrompts, setIsLoadingStoryPrompts] = useState(false);
  const [renderingChapterIndex, setRenderingChapterIndex] = useState<number | null>(null);
  const [editingChapterIndex, setEditingChapterIndex] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editLines, setEditLines] = useState<ScriptLine[]>([]);
  const [isSavingScript, setIsSavingScript] = useState(false);
  const [playtestMode, setPlaytestMode] = useState(true);
  const [directorNote, setDirectorNote] = useState("");

  // Invite panel state
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [isMintingInvite, setIsMintingInvite] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Prompt composer state
  const [promptTitle, setPromptTitle] = useState("");
  const [promptScene, setPromptScene] = useState("");
  const [promptIntent, setPromptIntent] = useState<"sheet" | "behavior" | "voice" | "story">("story");
  const [promptAudience, setPromptAudience] = useState<string>("all");
  // Until the DM picks: a question to the table is answered at the table, one to a single player stays between them.
  const [heardByChoice, setHeardByChoice] = useState<"party" | "dm" | null>(null);
  const heardBy = heardByChoice ?? (promptAudience === "all" ? "party" : "dm");
  const [isPublishing, setIsPublishing] = useState(false);

  // Resolve AT-Proto session (same-origin cookie from apps/web)
  useEffect(() => {
    let cancelled = false;
    fetchSession().then((s) => {
      if (!cancelled) {
        setSession(s);
        setAuthChecked(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load campaigns for the signed-in user
  useEffect(() => {
    if (!authChecked) return;
    if (!session && !import.meta.env.DEV) return;
    let cancelled = false;
    fetchCampaigns(session?.did).then((list) => {
      if (cancelled) return;
      // Prefer campaigns where this user is DM
      const sorted = [...list].sort((a, b) => {
        const aDm = session && a.campaign.dm === session.did ? 0 : 1;
        const bDm = session && b.campaign.dm === session.did ? 0 : 1;
        return aDm - bDm;
      });
      setCampaigns(sorted);
      setSelectedCampaignId((current) => {
        if (current && sorted.some((c) => c.id === current)) return current;
        return sorted[0]?.id ?? current;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [authChecked, session]);

  const activeThresholds = playtestMode ? PLAYTEST_THRESHOLDS : undefined;

  const fetchCampaignState = useCallback(
    async (cId: string) => {
      const [detail, told] = await Promise.all([fetchCampaignDetail(cId), fetchSecrets(cId).catch(() => null)]);
      const charIds = detail?.party.map((p) => p.id) ?? [];
      if (charIds.length > 0) {
        const [r, p, s] = await Promise.all([
          fetchReadiness(cId, charIds, activeThresholds),
          fetchPrompts(cId),
          fetchSuggestedPrompts(cId, charIds),
        ]);
        return { detail, readiness: r, prompts: p, suggestions: s, secrets: told };
      }
      const p = await fetchPrompts(cId);
      return { detail, readiness: null, prompts: p, suggestions: [], secrets: told };
    },
    [activeThresholds],
  );

  // Refresh current campaign data
  const refreshCampaign = useCallback(
    async (cId: string) => {
      if (!cId) return;
      setStatus("Refreshing…");
      const next = await fetchCampaignState(cId);
      setCampaignDetail(next.detail);
      setReadiness(next.readiness);
      setPrompts(next.prompts);
      setSuggestions(next.suggestions);
      setSecrets(next.secrets);
      setStatus("");
    },
    [fetchCampaignState],
  );

  useEffect(() => {
    if (!selectedCampaignId) return;
    let cancelled = false;
    void fetchCampaignState(selectedCampaignId).then((next) => {
      if (cancelled) return;
      setInviteCode(null);
      setCopiedInvite(false);
      setCampaignDetail(next.detail);
      setReadiness(next.readiness);
      setPrompts(next.prompts);
      setSuggestions(next.suggestions);
      setSecrets(next.secrets);
      setStatus("");
    });
    return () => {
      cancelled = true;
    };
  }, [selectedCampaignId, fetchCampaignState]);

  const party = useMemo(() => campaignDetail?.party ?? [], [campaignDetail]);
  const characterIds = useMemo(() => party.map((p) => p.id), [party]);
  const nameById = useMemo(
    () => Object.fromEntries(party.map((p) => [p.id, p.profile?.displayName || p.id])),
    [party],
  );
  const isOwner = !campaignDetail || !session || campaignDetail.campaign.dm === session.did;

  async function handleMintInvite() {
    if (!selectedCampaignId) return;
    setIsMintingInvite(true);
    setCopiedInvite(false);
    try {
      const { code } = await createInviteApi(selectedCampaignId, session?.did);
      setInviteCode(code);
      setStatus(`Invite ready: ${code}`);
    } catch (err) {
      setStatus(`Could not create invite: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsMintingInvite(false);
    }
  }

  async function handleCopyInvite() {
    if (!inviteCode) return;
    const url = `${window.location.origin}/join?code=${encodeURIComponent(inviteCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
    } catch {
      setStatus(`Share this invite link: ${url}`);
    }
  }

  async function handleSyncReplies() {
    if (!selectedCampaignId) return;
    setIsSyncing(true);
    setStatus("Checking for new answers…");
    try {
      const res = await syncCampaignApi(selectedCampaignId, session?.did);
      await refreshCampaign(selectedCampaignId);
      setStatus(
        `Checked ${res.promptsChecked} ${res.promptsChecked === 1 ? "question" : "questions"} for ${res.charactersSynced} ${res.charactersSynced === 1 ? "character" : "characters"}.`,
      );
    } catch (err) {
      setStatus(`Couldn't check for answers: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleGenerate() {
    if (!readiness?.ready || characterIds.length === 0) return;
    setIsGenerating(true);
    setStatus("Writing the chapter script…");
    try {
      const { chapter, renderPlan } = await draftChapterScriptApi(selectedCampaignId, characterIds, {
        ...(directorNote.trim() ? { directorNote: directorNote.trim() } : {}),
        ...(activeThresholds ? { thresholds: activeThresholds } : {}),
        visibility: "dm_draft",
        ...(session?.did ? { actingDid: session.did } : {}),
      });
      setDirectorNote("");
      const estMin = Math.max(1, Math.round(renderPlan.totalCharacters / 15 / 60));
      setStatus(
        `“${chapter.title}” scripted (${renderPlan.spokenCount} spoken lines, ${renderPlan.totalCharacters.toLocaleString()} chars, ~${estMin} min). Review it below, then render audio.`,
      );
      await refreshCampaign(selectedCampaignId);
    } catch (err) {
      setStatus(`Couldn't write the script: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleSuggestStoryPrompts() {
    if (!selectedCampaignId || characterIds.length === 0) return;
    setIsLoadingStoryPrompts(true);
    setStatus("Asking the narrator for story prompts…");
    try {
      const next = await fetchSuggestedPrompts(selectedCampaignId, characterIds, { story: true });
      setSuggestions(next);
      setStatus(next.length > 0 ? `Loaded ${next.length} prompt suggestions.` : "No new prompt suggestions yet.");
    } catch (err) {
      setStatus(`Couldn't suggest prompts: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsLoadingStoryPrompts(false);
    }
  }

  function openScriptEditor(ch: Chapter) {
    setEditingChapterIndex(ch.index);
    setEditTitle(ch.title);
    setEditLines(ch.script.map((line) => ({ ...line })));
  }

  async function handleSaveScript(ch: Chapter) {
    if (!selectedCampaignId) return;
    const chapterId = `chapter.${selectedCampaignId}.${ch.index}`;
    setIsSavingScript(true);
    setStatus(`Saving script for Chapter ${ch.index}…`);
    try {
      const cleaned = editLines
        .map((line): ScriptLine => {
          const base: ScriptLine = {
            speaker: line.speaker.trim() || "narrator",
            text: line.text.trim(),
            ...(line.direction?.trim() ? { direction: line.direction.trim() } : {}),
            ...(line.spoken === false ? { spoken: false } : {}),
            ...(line.pauseAfterMs !== undefined ? { pauseAfterMs: line.pauseAfterMs } : {}),
            ...(line.paragraph !== undefined ? { paragraph: line.paragraph } : {}),
            ...(line.musicCue ? { musicCue: line.musicCue } : {}),
          };
          return base;
        })
        .filter((line) => line.text.length > 0);
      const { renderPlan } = await updateChapterScriptApi(
        selectedCampaignId,
        chapterId,
        { title: editTitle.trim() || ch.title, script: cleaned },
        session?.did,
      );
      setEditingChapterIndex(null);
      setStatus(
        `Saved Chapter ${ch.index} (${renderPlan.spokenCount} spoken lines, ${renderPlan.totalCharacters.toLocaleString()} chars).`,
      );
      await refreshCampaign(selectedCampaignId);
    } catch (err) {
      setStatus(`Couldn't save script: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSavingScript(false);
    }
  }

  async function handleRenderAudio(ch: Chapter) {
    if (!selectedCampaignId) return;
    const chapterId = `chapter.${selectedCampaignId}.${ch.index}`;
    setRenderingChapterIndex(ch.index);
    setStatus(`Rendering voices for “${ch.title}”…`);
    try {
      const { chapter } = await renderChapterAudioApi(selectedCampaignId, chapterId, {
        characterIds,
        visibility: ch.visibility ?? "dm_draft",
        ...(session?.did ? { actingDid: session.did } : {}),
      });
      const dur = chapter.durationMs ? ` (${formatDurationMs(chapter.durationMs)})` : "";
      setStatus(`Audio ready for “${chapter.title}”${dur}.`);
      await refreshCampaign(selectedCampaignId);
    } catch (err) {
      setStatus(`Couldn't render audio: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRenderingChapterIndex(null);
    }
  }

  async function handleToggleVisibility(ch: Chapter) {
    if (!selectedCampaignId) return;
    const chapterId = `chapter.${selectedCampaignId}.${ch.index}`;
    const nextVis = ch.visibility === "dm_draft" ? "party" : "dm_draft";
    setStatus(nextVis === "party" ? `Releasing “${ch.title}” to the party…` : `Holding “${ch.title}” as DM draft…`);
    try {
      await updateChapterScriptApi(selectedCampaignId, chapterId, { visibility: nextVis }, session?.did);
      setStatus(nextVis === "party" ? `“${ch.title}” is now live for the party.` : `“${ch.title}” is held as a DM draft.`);
      await refreshCampaign(selectedCampaignId);
    } catch (err) {
      setStatus(`Couldn't update visibility: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handlePublishPrompt(e: React.FormEvent) {
    e.preventDefault();
    if (!promptTitle.trim() || !selectedCampaignId) return;
    setIsPublishing(true);
    setStatus("Sending your question…");
    try {
      const audience = promptAudience === "all" ? [] : [promptAudience];
      await publishPromptApi(
        {
          campaignId: selectedCampaignId,
          title: promptTitle.trim(),
          scene: promptScene.trim() || undefined,
          intent: promptIntent,
          audience,
          heardBy,
        },
        session?.did,
      );
      setPromptTitle("");
      setPromptScene("");
      setHeardByChoice(null);
      setStatus("Sent. Your players can answer now. You can share it to your group from the list below.");
      await refreshCampaign(selectedCampaignId);
    } catch (err) {
      setStatus(`Couldn't send your question: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsPublishing(false);
    }
  }

  /** The DM's choice to use a secret: its words go in the note, which they can edit before making the chapter. */
  function addSecretToNote(name: string, words: string) {
    const line = `${name}'s secret: ${words}`;
    const note = directorNote.includes(line) ? directorNote : [directorNote.trim(), line].filter(Boolean).join(" ");
    if (note.length > MAX_NOTE) {
      setStatus("That won't fit in the chapter note. Write a shorter version in your own words.");
      return;
    }
    setDirectorNote(note);
    setStatus("Added to the chapter note. Edit it however you like before you make the chapter.");
    document.getElementById("director-note")?.focus();
  }

  function applySuggestion(s: PromptSuggestion) {
    setPromptTitle(s.title);
    setPromptScene(s.scene);
    setPromptIntent(s.intent);
    if (s.characterId) {
      setPromptAudience(s.characterId);
    } else {
      setPromptAudience("all");
    }
  }

  if (!authChecked) {
    return (
      <main style={styles.main}>
        <div style={styles.page}>
          <p style={styles.muted}>Loading…</p>
        </div>
      </main>
    );
  }

  if (!session && !import.meta.env.DEV) {
    return (
      <main style={styles.main}>
        <div style={{ ...styles.page, maxWidth: 480, paddingTop: "5rem" }}>
          <h1 style={styles.h1}>DM console</h1>
          <p style={{ ...styles.muted, marginTop: "1rem", lineHeight: 1.5 }}>
            Sign in to Bardcast first, then come back here.
          </p>
          <div style={{ marginTop: "1.5rem" }}>
            <a
              href="/"
              style={{ ...styles.candleBtn, textDecoration: "none", display: "inline-block" }}
            >
              Sign in at Bardcast
            </a>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main style={styles.main}>
      <div style={styles.page}>
        {/* Header and Campaign Selector */}
        <header style={styles.header}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 4 }}>
              <a href="/" style={{ color: color.chalkDim, fontSize: "0.85rem", textDecoration: "none" }}>
                ‹ Back to Bardcast
              </a>
              {session && (
                <span style={{ ...styles.muted, fontFamily: font.mono, fontSize: "0.75rem" }}>
                  {session.handle ? `@${session.handle}` : session.did}
                </span>
              )}
            </div>
              <h1 style={styles.h1}>DM console</h1>
          </div>
          <div style={styles.campaignPicker}>
            <label htmlFor="campaign-select" style={styles.muted}>
              Campaign:
            </label>
            <select
              id="campaign-select"
              value={selectedCampaignId}
              onChange={(e) => setSelectedCampaignId(e.target.value)}
              style={styles.select}
            >
              {campaigns.length > 0 ? (
                campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.campaign.title} ({c.id})
                  </option>
                ))
              ) : (
                <option value="">No campaigns yet</option>
              )}
            </select>
            <button style={styles.btnSecondary} onClick={() => void refreshCampaign(selectedCampaignId)} disabled={!selectedCampaignId}>
              Refresh
            </button>
          </div>
        </header>

        {!selectedCampaignId && (
          <div style={styles.campaignMeta}>
            <p style={{ margin: 0 }}>You don't have any campaigns yet.</p>
            <p style={{ ...styles.muted, marginTop: 6, marginBottom: 0 }}>
              <a href="/campaigns/new" style={{ color: color.candle }}>
                Start a campaign
              </a>{" "}
              and come back here to invite your players.
            </p>
          </div>
        )}

        {campaignDetail && (
          <div style={styles.campaignMeta}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
              <div>
                <p style={{ margin: "0 0 4px", fontSize: "1.1rem", fontFamily: font.display }}>
                  {campaignDetail.campaign.title}
                </p>
                {campaignDetail.campaign.premise && (
                  <p style={{ ...styles.muted, margin: 0 }}>{campaignDetail.campaign.premise}</p>
                )}
                {!isOwner && (
                  <p style={{ color: color.hearthSoft, fontSize: "0.8rem", margin: "6px 0 0" }}>
                    You're a player in this campaign, so you can look but not change anything here.
                  </p>
                )}
              </div>
              {isOwner && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  {inviteCode ? (
                    <>
                      <span style={{ fontFamily: font.mono, fontSize: "0.95rem", letterSpacing: "0.1em", padding: "0.45rem 0.75rem", background: color.felt, borderRadius: shape.radius.chip, border: `1px solid ${color.feltLine}` }}>
                        {inviteCode}
                      </span>
                      <button style={styles.btnSecondary} onClick={() => void handleCopyInvite()}>
                        {copiedInvite ? "Copied link" : "Copy invite link"}
                      </button>
                    </>
                  ) : (
                    <button style={styles.btnSecondary} onClick={() => void handleMintInvite()} disabled={isMintingInvite}>
                      {isMintingInvite ? "Creating…" : "New invite link"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {status && <div style={styles.statusBar}>{status}</div>}

        {/* Readiness Gate Section */}
        <section style={styles.section}>
          <div style={styles.sectionHeader}>
            <div>
              <h2 style={styles.h2}>Next chapter</h2>
              <p style={{ ...styles.muted, margin: 0 }}>
                {readiness?.ready
                  ? "Everyone's ready. You can make the next chapter."
                  : "Waiting on answers from the party."}
              </p>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 8, fontSize: "0.8rem", color: color.chalkDim, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={playtestMode}
                  onChange={(e) => setPlaytestMode(e.target.checked)}
                />
                Playtest mode: one answer and a voice each is enough. Turn off to require 5 traits and 8 examples.
              </label>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <button
                style={styles.btnSecondary}
                disabled={!selectedCampaignId || isSyncing || !isOwner}
                onClick={() => void handleSyncReplies()}
              >
                {isSyncing ? "Checking…" : "Check for answers"}
              </button>
              {/* The Candle: single lit action when the gate is ready */}
              <button
                style={{
                  ...styles.candleBtn,
                  ...(readiness?.ready && !isGenerating && isOwner ? null : styles.candleBtnDisabled),
                }}
                disabled={!readiness?.ready || isGenerating || !isOwner}
                onClick={() => void handleGenerate()}
              >
                {isGenerating ? "Writing script…" : "Write chapter script"}
              </button>
            </div>
          </div>

          {isOwner && selectedCampaignId && (
            <div style={{ marginBottom: 14, display: "flex", flexDirection: "column", gap: 6 }}>
              <label htmlFor="director-note" style={styles.label}>
                Note for this chapter (optional)
              </label>
              <input
                id="director-note"
                type="text"
                maxLength={MAX_NOTE}
                placeholder="End on a cliffhanger at the bridge"
                value={directorNote}
                onChange={(e) => setDirectorNote(e.target.value)}
                disabled={isGenerating}
                style={styles.input}
              />
            </div>
          )}

          {characterIds.length === 0 ? (
            <p style={styles.muted}>No players yet. Make an invite link above and send it to them.</p>
          ) : readiness ? (
            <div style={styles.grid}>
              {Object.entries(readiness.perCharacter).map(([id, r]) => (
                <CharacterCard
                  key={id}
                  id={id}
                  campaignId={selectedCampaignId}
                  displayName={nameById[id] ?? id}
                  r={r}
                />
              ))}
            </div>
          ) : (
            <p style={styles.muted}>Loading the party…</p>
          )}
        </section>

        {/* Ask the party: Compose & Suggestions */}
        <section style={styles.section}>
          <div style={styles.sectionHeader}>
            <div>
              <h2 style={styles.h2}>Ask the party</h2>
              <p style={{ ...styles.muted, margin: 0 }}>
                Players answer out loud. What they say shapes their characters and the next chapter.
              </p>
            </div>
            {isOwner && selectedCampaignId && (
              <button
                type="button"
                style={styles.btnSecondary}
                disabled={isLoadingStoryPrompts || characterIds.length === 0}
                onClick={() => void handleSuggestStoryPrompts()}
              >
                {isLoadingStoryPrompts ? "Thinking…" : "Suggest story prompts"}
              </button>
            )}
          </div>

          {/* Suggestions from the loop */}
          {suggestions.length > 0 && (
            <div style={styles.suggestionsContainer}>
              <span style={styles.label}>Suggested questions</span>
              <div style={styles.suggestionList}>
                {suggestions.map((s, idx) => (
                  <div key={idx} style={styles.suggestionCard}>
                    <div style={{ flex: 1 }}>
                      <span style={styles.tag}>{INTENT[s.intent]}</span>
                      {s.characterId && (
                        <span style={{ ...styles.tag, marginLeft: 6 }}>for {nameById[s.characterId] ?? s.characterId}</span>
                      )}
                      <p style={{ margin: "6px 0 2px", fontWeight: 500 }}>{s.title}</p>
                      <p style={{ ...styles.muted, margin: 0, fontSize: "0.8rem" }}>{s.rationale}</p>
                    </div>
                    <button style={styles.btnSmall} onClick={() => applySuggestion(s)}>
                      Use this
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Prompt composer form */}
          <form onSubmit={(e) => void handlePublishPrompt(e)} style={styles.composerForm}>
            <div style={styles.formRow}>
              <div style={{ flex: 2, display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={styles.label}>Question</label>
                <input
                  type="text"
                  placeholder="What memory made you swear never to back down?"
                  value={promptTitle}
                  onChange={(e) => setPromptTitle(e.target.value)}
                  required
                  style={styles.input}
                />
              </div>

              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={styles.label}>Who it's for</label>
                <select
                  value={promptAudience}
                  onChange={(e) => setPromptAudience(e.target.value)}
                  style={styles.select}
                >
                  <option value="all">Whole party</option>
                  {characterIds.map((cId) => (
                    <option key={cId} value={cId}>
                      {nameById[cId] ?? cId}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={styles.label}>What it's for</label>
                <select
                  value={promptIntent}
                  onChange={(e) => setPromptIntent(e.target.value as typeof promptIntent)}
                  style={styles.select}
                >
                  <option value="story">Story</option>
                  <option value="sheet">Character traits</option>
                  <option value="behavior">How they act</option>
                  <option value="voice">Voice sample</option>
                </select>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={styles.label}>Set the scene (optional)</label>
              <textarea
                placeholder="It's past midnight, and the lantern is still warm."
                value={promptScene}
                onChange={(e) => setPromptScene(e.target.value)}
                rows={2}
                style={styles.textarea}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "1rem", flexWrap: "wrap" }}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6, flex: "1 1 260px" }}>
                <label htmlFor="heard-by" style={styles.label}>Who can hear the answers</label>
                <select
                  id="heard-by"
                  aria-describedby="heard-by-note"
                  value={heardBy}
                  onChange={(e) => setHeardByChoice(e.target.value as "party" | "dm")}
                  style={styles.select}
                >
                  <option value="party">The whole party</option>
                  <option value="dm">Only me</option>
                </select>
                <span id="heard-by-note" style={{ ...styles.muted, fontSize: "0.8rem" }}>
                  {heardBy === "dm" ? "What they say stays out of the episode, unless you put it in the chapter note. " : ""}
                  Players see this choice before they record, and it can't be changed later.
                </span>
              </div>
              <button
                type="submit"
                disabled={isPublishing || !promptTitle.trim() || !selectedCampaignId || !isOwner}
                style={{
                  ...styles.btnSecondary,
                  fontWeight: 600,
                  opacity: isPublishing || !promptTitle.trim() || !selectedCampaignId || !isOwner ? 0.5 : 1,
                }}
              >
                {isPublishing ? "Sending…" : "Send question"}
              </button>
            </div>
          </form>

          {/* Published Prompts Log */}
          {prompts.length > 0 && (
            <div style={{ marginTop: 20 }}>
              <span style={styles.label}>Questions sent ({prompts.length})</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
                {prompts.map((p, i) => {
                  const share = isOwner && campaignDetail && p.answers?.waiting.length ? questionMessage(selectedCampaignId, campaignDetail.campaign.title, p) : null;
                  return (
                  <div key={i} style={styles.promptItem}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                      <span style={{ fontWeight: 500, fontSize: "0.95rem" }}>{p.title}</span>
                      <span style={styles.tag}>{INTENT[p.intent]}</span>
                    </div>
                    {p.scene && <p style={{ ...styles.muted, margin: "4px 0 0", fontSize: "0.85rem" }}>{p.scene}</p>}
                    <span style={{ ...styles.muted, fontSize: "0.75rem", marginTop: 4, display: "block" }}>
                      {new Date(p.createdAt).toLocaleString()} · for{" "}
                      {p.audience && p.audience.length > 0
                        ? p.audience.map((u) => nameById[u.replace(/^at:\/\//, "")] ?? u).join(", ")
                        : "the whole party"}
                      {p.answers && p.answers.answered.length + p.answers.waiting.length > 0 && (
                        <>
                          {" · "}
                          <span style={{ color: p.answers.waiting.length === 0 ? color.moss : color.chalk }}>
                            {p.answers.waiting.length === 0
                              ? "everyone's answered"
                              : `${p.answers.answered.length} of ${p.answers.answered.length + p.answers.waiting.length} answered, waiting on ${p.answers.waiting.map((id) => nameById[id] ?? "a new player").join(", ")}`}
                          </span>
                        </>
                      )}
                      {p.heardBy === "party" ? " · the party can hear" : " · only you can hear"}
                    </span>
                    {p.antiphonyPromptUri && (!p.answers || p.answers.answered.length > 0) && (
                      <HearAnswers label="Hear the answers" load={() => fetchAnswers(selectedCampaignId, p.antiphonyPromptUri!)} nameById={nameById} />
                    )}
                    {share && <ShareButton message={share} />}
                  </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* What players told the DM unasked. Nothing here is waiting on the DM. */}
        {isOwner && (secrets === null || secrets.length > 0) && (
          <section style={styles.section}>
            <h2 style={styles.h2}>Told only to you</h2>
            {secrets === null ? (
              <p style={{ ...styles.muted, margin: 0 }}>We couldn't check for secrets. Refresh to try again.</p>
            ) : (
              <>
                <p style={{ ...styles.muted, margin: 0 }}>
                  Secrets from your players. Use them or don't: they stay out of the episode unless you add them to the chapter note.
                </p>
                <HearAnswers
                  key={selectedCampaignId}
                  label={secrets.length === 1 ? "Hear the secret" : `Hear ${secrets.length} secrets`}
                  load={() => fetchSecrets(selectedCampaignId)}
                  nameById={nameById}
                  onUse={addSecretToNote}
                />
              </>
            )}
          </section>
        )}

        {/* Chronicle / Chapters Section */}
        <section style={styles.section}>
          <h2 style={styles.h2}>Chapters</h2>

          {campaignDetail?.chapters && campaignDetail.chapters.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {campaignDetail.chapters.map((ch: Chapter) => {
                const badgeTone =
                  ch.status === "ready"
                    ? { background: color.moss, color: color.felt }
                    : ch.status === "script_ready"
                      ? { background: color.feltWorn, color: color.candle }
                      : ch.status === "writing" || ch.status === "rendering"
                        ? { background: color.feltWorn, color: color.chalk }
                        : ch.status === "awaiting_input"
                          ? { background: color.hearthSoft, color: color.felt }
                          : ch.status === "failed"
                            ? { background: color.hearth, color: color.chalk }
                            : { background: color.feltLine, color: color.chalkDim };
                const unpairedRolls = (ch.rollLog ?? []).slice(ch.beats?.length ?? 0);
                const spokenLines = (ch.script ?? []).filter((l) => l.spoken !== false && l.text.trim());
                const totalChars = spokenLines.reduce((sum, l) => sum + l.text.trim().length, 0);
                const estMinutes = totalChars > 0 ? Math.max(1, Math.round(totalChars / 15 / 60)) : 0;
                const isEditing = editingChapterIndex === ch.index;
                const isBusy =
                  renderingChapterIndex === ch.index || ch.status === "writing" || ch.status === "rendering";
                const canRender =
                  isOwner &&
                  !isBusy &&
                  ((ch.script?.length ?? 0) > 0 || Boolean(ch.transcript?.trim()));
                return (
                <article key={ch.index} style={styles.chapterCard}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={styles.eyebrow}>
                          Chapter {ch.index}
                          {ch.storyDate ? ` · ${ch.storyDate}` : ""}
                        </span>
                        {ch.seed !== undefined && (
                          <span style={{ ...styles.muted, fontFamily: font.mono, fontSize: "0.7rem" }}>
                            seed {ch.seed}
                          </span>
                        )}
                        {spokenLines.length > 0 && (
                          <span style={{ ...styles.muted, fontFamily: font.mono, fontSize: "0.7rem" }}>
                            {spokenLines.length} lines · {totalChars.toLocaleString()} chars ·{" "}
                            {ch.durationMs ? formatDurationMs(ch.durationMs) : `~${estMinutes} min`}
                          </span>
                        )}
                      </div>
                      <h3 style={{ margin: "2px 0 6px", fontFamily: font.display, fontSize: "1.3rem" }}>
                        {ch.title}
                      </h3>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      {ch.visibility && (
                        <span style={styles.tag}>
                          {ch.visibility === "dm_draft" ? "DM draft" : "Party"}
                        </span>
                      )}
                      <span
                        style={{
                          ...styles.tag,
                          ...badgeTone,
                        }}
                      >
                        {CHAPTER_STATUS[ch.status]}
                      </span>
                    </div>
                  </div>

                  {/* Audio player if audio is rendered */}
                  {ch.audioRef ? (
                    <div style={{ margin: "10px 0" }}>
                      <audio controls src={ch.audioRef} style={{ width: "100%" }} />
                    </div>
                  ) : (
                    <p style={{ ...styles.muted, fontSize: "0.85rem", margin: "6px 0" }}>
                      {ch.status === "script_ready"
                        ? "Script ready for review. Edit below if needed, then render audio."
                        : "No audio yet."}
                    </p>
                  )}

                  {/* DM controls: edit script, render/re-render audio, release/hold */}
                  {isOwner && (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                      {!isEditing && ch.status !== "writing" && ch.status !== "rendering" && (
                        <button
                          type="button"
                          style={styles.btnSecondary}
                          onClick={() => openScriptEditor(ch)}
                        >
                          Edit script
                        </button>
                      )}
                      {canRender && (
                        <button
                          type="button"
                          style={styles.btnSecondary}
                          disabled={isBusy}
                          onClick={() => void handleRenderAudio(ch)}
                        >
                          {renderingChapterIndex === ch.index
                            ? "Rendering…"
                            : ch.audioRef
                              ? "Re-render audio"
                              : "Render audio"}
                        </button>
                      )}
                      {ch.status === "ready" && (
                        <button
                          type="button"
                          style={styles.btnSecondary}
                          onClick={() => void handleToggleVisibility(ch)}
                        >
                          {ch.visibility === "dm_draft" ? "Release to party" : "Hold as draft"}
                        </button>
                      )}
                    </div>
                  )}

                  {ch.status === "ready" && ch.visibility !== "dm_draft" && campaignDetail && (
                    <ShareButton message={episodeMessage(selectedCampaignId, campaignDetail.campaign.title, ch)} />
                  )}

                  {/* Inline script editor */}
                  {isEditing && (
                    <div style={{ marginTop: 12, padding: "1rem", background: color.feltRaised, borderRadius: shape.radius.card, border: `1px solid ${color.feltLine}`, display: "flex", flexDirection: "column", gap: 10 }}>
                      <label style={styles.label}>
                        Chapter title
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          style={{ ...styles.input, width: "100%", marginTop: 4, boxSizing: "border-box" }}
                        />
                      </label>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 360, overflowY: "auto", paddingRight: 4 }}>
                        {editLines.map((line, li) => (
                          <div key={li} style={{ padding: 8, background: color.felt, borderRadius: shape.radius.well, border: `1px solid ${color.feltLine}`, display: "flex", flexDirection: "column", gap: 6 }}>
                            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                              <select
                                value={line.speaker}
                                onChange={(e) => {
                                  const next = [...editLines];
                                  next[li] = { ...line, speaker: e.target.value };
                                  setEditLines(next);
                                }}
                                style={styles.select}
                              >
                                <option value="narrator">Narrator</option>
                                {characterIds.map((cid) => (
                                  <option key={cid} value={cid}>
                                    {nameById[cid] ?? cid}
                                  </option>
                                ))}
                                {line.speaker !== "narrator" && !characterIds.includes(line.speaker) && (
                                  <option value={line.speaker}>{line.speaker}</option>
                                )}
                              </select>
                              <input
                                type="text"
                                placeholder="direction (optional)"
                                value={line.direction ?? ""}
                                onChange={(e) => {
                                  const next = [...editLines];
                                  next[li] = { ...line, direction: e.target.value };
                                  setEditLines(next);
                                }}
                                style={{ ...styles.input, flex: "1 1 140px", padding: "0.4rem 0.6rem", fontSize: "0.8rem" }}
                              />
                              <label style={{ ...styles.muted, fontSize: "0.75rem", display: "inline-flex", alignItems: "center", gap: 4 }}>
                                <input
                                  type="checkbox"
                                  checked={line.spoken !== false}
                                  onChange={(e) => {
                                    const next = [...editLines];
                                    next[li] = { ...line, spoken: e.target.checked };
                                    setEditLines(next);
                                  }}
                                />
                                spoken
                              </label>
                              <button
                                type="button"
                                style={styles.btnSmall}
                                onClick={() => setEditLines(editLines.filter((_, idx) => idx !== li))}
                              >
                                Remove
                              </button>
                            </div>
                            <textarea
                              rows={2}
                              value={line.text}
                              onChange={(e) => {
                                const next = [...editLines];
                                next[li] = { ...line, text: e.target.value };
                                setEditLines(next);
                              }}
                              style={{ ...styles.textarea, width: "100%", boxSizing: "border-box", fontSize: "0.85rem" }}
                            />
                          </div>
                        ))}
                      </div>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "space-between" }}>
                        <button
                          type="button"
                          style={styles.btnSmall}
                          onClick={() => setEditLines([...editLines, { speaker: "narrator", text: "" }])}
                        >
                          Add line
                        </button>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            type="button"
                            style={styles.btnSecondary}
                            disabled={isSavingScript}
                            onClick={() => setEditingChapterIndex(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            style={styles.btnSecondary}
                            disabled={isSavingScript}
                            onClick={() => void handleSaveScript(ch)}
                          >
                            {isSavingScript ? "Saving…" : "Save script"}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Beats & dice rolls */}
                  {((ch.beats && ch.beats.length > 0) || unpairedRolls.length > 0) && (
                    <div style={{ marginTop: 8 }}>
                      <span style={{ ...styles.muted, fontSize: "0.8rem" }}>What happened</span>
                      <ul style={{ margin: "6px 0 0", paddingLeft: 18, color: color.chalkDim, fontSize: "0.85rem", display: "flex", flexDirection: "column", gap: 6 }}>
                        {(ch.beats ?? []).map((b, bi) => {
                          const roll = ch.rollLog?.[bi];
                          const formatted = formatBeatLabel(b.summary, nameById);
                          return (
                            <li key={bi}>
                              <span>{formatted}</span>
                              {b.decisionNode && (
                                <span style={{ ...styles.tag, marginLeft: 6, borderColor: color.feltWorn, color: color.chalkDim }}>
                                  decision
                                </span>
                              )}
                              {roll && <RollBadge roll={roll} />}
                            </li>
                          );
                        })}
                        {unpairedRolls.map((roll, ri) => (
                          <li key={`roll-${ri}`}>
                            <span>{formatBeatLabel(roll.label, nameById)}</span>
                            <RollBadge roll={roll} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Script dialogue excerpts */}
                  {!isEditing && ch.script && ch.script.length > 0 && (
                    <details style={{ marginTop: 10, cursor: "pointer" }} open={ch.status === "script_ready"}>
                      <summary style={{ ...styles.muted, fontSize: "0.85rem" }}>
                        Read script ({ch.script.length} lines)
                      </summary>
                      <div style={styles.scriptBox}>
                        {ch.script.map((line, li) =>
                          line.spoken === false ? (
                            <div
                              key={li}
                              style={{
                                marginBottom: 6,
                                paddingTop: li > 0 ? 6 : 0,
                                borderTop: li > 0 ? `1px solid ${color.feltLine}` : undefined,
                                fontStyle: "italic",
                                fontFamily: font.mono,
                                fontSize: "0.75rem",
                                color: color.chalkDim,
                              }}
                            >
                              {line.musicCue ? `[music: ${line.musicCue}]` : line.text}
                            </div>
                          ) : (
                            <div key={li} style={{ marginBottom: 6 }}>
                              <span style={{ fontWeight: 600, color: color.chalk }}>
                                {line.speaker === "narrator" ? "Narrator" : (nameById[line.speaker] ?? line.speaker)}:{" "}
                              </span>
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
                </article>
                );
              })}
            </div>
          ) : (
            <p style={styles.muted}>No chapters yet.</p>
          )}
        </section>
      </div>
    </main>
  );
}

function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, "0")}`;
}

function formatBeatLabel(label: string, nameById: Record<string, string>): string {
  for (const [id, name] of Object.entries(nameById)) {
    const prefix = `${id}: `;
    if (label.startsWith(prefix)) {
      return `${name}: ${label.slice(prefix.length)}`;
    }
  }
  return label;
}

function RollBadge({ roll }: { roll: NonNullable<Chapter["rollLog"]>[number] }) {
  const mod = roll.modifier >= 0 ? `+${roll.modifier}` : String(roll.modifier);
  const toneColor =
    roll.outcome === "critical-success"
      ? color.moss
      : roll.outcome === "failure" || roll.outcome === "critical-failure"
        ? color.hearthSoft
        : color.chalk;
  return (
    <span
      style={{
        display: "inline-block",
        marginLeft: 8,
        fontFamily: font.mono,
        fontSize: "0.72rem",
        padding: "1px 6px",
        borderRadius: shape.radius.chip,
        border: `1px solid ${color.feltLine}`,
        color: toneColor,
      }}
    >
      {roll.ability ? `${roll.ability} ` : ""}d20:{roll.d20} ({mod}) = {roll.total} vs DC {roll.dc} · {roll.outcome}
    </span>
  );
}

function CharacterCard({
  id,
  campaignId,
  displayName,
  r,
}: {
  id: string;
  campaignId: string;
  displayName: string;
  r: CharacterReadiness;
}) {
  return (
    <article style={{ ...styles.card, borderColor: r.ready ? color.moss : color.feltLine }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "0.6rem", gap: 8 }}>
        <div>
          <h3 style={{ margin: 0, fontFamily: font.display, fontSize: "1.1rem" }}>{displayName}</h3>
          {displayName !== id && (
            <span style={{ fontFamily: font.mono, fontSize: "0.7rem", color: color.chalkDim }}>{id}</span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <a
            href={`/campaigns/${encodeURIComponent(campaignId)}/characters/${encodeURIComponent(id)}`}
            style={{ fontFamily: font.mono, fontSize: "0.72rem", color: color.chalkDim, textDecoration: "none" }}
          >
            Sheet ›
          </a>
          <span
            style={{
              fontFamily: font.mono,
              fontSize: "0.75rem",
              color: r.ready ? color.moss : color.chalkDim,
            }}
          >
            {r.ready ? "ready" : "gathering"}
          </span>
        </div>
      </div>
      <Axis label="Sheet" pct={r.sheet.progress} detail={r.sheet.detail} />
      <Axis label="Behavior" pct={r.behavior.progress} detail={r.behavior.detail} />
      <Axis label="Voice" pct={r.voice.progress} detail={r.voice.detail} />
      {!r.ready && r.nextFocus && (
        <p style={{ ...styles.muted, margin: "8px 0 0", fontSize: "0.8rem" }}>
          Ask about: <strong style={{ color: color.chalk }}>{INTENT[r.nextFocus]}</strong>
        </p>
      )}
    </article>
  );
}

function Axis({ label, pct, detail }: { label: string; pct: number; detail: string }) {
  return (
    <div style={{ marginBottom: "0.4rem" }}>
      <div style={styles.axisHead}>
        <span>{label}</span>
        <span style={styles.muted}>{detail}</span>
      </div>
      <div style={styles.track}>
        <div style={{ ...styles.fill, width: `${Math.round(pct * 100)}%` }} />
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  main: { minHeight: "100vh", background: color.felt, color: color.chalk, fontFamily: font.ui },
  page: { maxWidth: 960, margin: "0 auto", padding: "2rem 1.5rem 4rem" },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-end",
    flexWrap: "wrap",
    gap: "1rem",
    borderBottom: `1px solid ${color.feltLine}`,
    paddingBottom: "1.5rem",
  },
  eyebrow: {
    fontFamily: font.mono,
    fontSize: "0.75rem",
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: color.chalkDim,
    display: "block",
  },
  h1: { fontFamily: font.display, fontWeight: 400, fontSize: "2rem", margin: "4px 0 0" },
  h2: { fontFamily: font.display, fontWeight: 400, fontSize: "1.4rem", margin: "0 0 4px" },
  campaignPicker: { display: "flex", alignItems: "center", gap: "0.5rem" },
  campaignMeta: {
    padding: "1rem 1.25rem",
    background: color.feltRaised,
    borderRadius: shape.radius.card,
    margin: "1.25rem 0",
    border: `1px solid ${color.feltLine}`,
  },
  section: {
    marginTop: "2rem",
    padding: "1.5rem",
    background: color.feltRaised,
    borderRadius: shape.radius.card,
    border: `1px solid ${color.feltLine}`,
  },
  sectionHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    flexWrap: "wrap",
    gap: "1rem",
    marginBottom: "1.25rem",
  },
  muted: { color: color.chalkDim, fontSize: "0.85rem" },
  statusBar: {
    padding: "0.75rem 1rem",
    background: color.feltRaised,
    color: color.candle,
    borderRadius: 8,
    border: `1px solid ${color.candle}`,
    margin: "1rem 0",
    fontSize: "0.9rem",
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))",
    gap: "1rem",
  },
  card: {
    border: `1px solid ${color.feltLine}`,
    borderRadius: shape.radius.card,
    padding: "1rem",
    background: color.felt,
  },
  axisHead: { display: "flex", justifyContent: "space-between", fontSize: "0.8rem", marginBottom: 3 },
  track: { height: 6, background: color.feltLine, borderRadius: 999, overflow: "hidden" },
  fill: { height: "100%", background: color.moss },
  candleBtn: {
    padding: "0.75rem 1.25rem",
    borderRadius: shape.radius.card,
    border: "none",
    color: color.felt,
    background: color.candle,
    fontWeight: 600,
    cursor: "pointer",
    boxShadow: `0 0 16px rgba(235, 170, 76, 0.35)`,
    transition: "transform 0.1s ease",
  },
  candleBtnDisabled: {
    background: color.feltLine,
    color: color.chalkDim,
    cursor: "not-allowed",
    boxShadow: "none",
  },
  btnSecondary: {
    padding: "0.6rem 1rem",
    borderRadius: shape.radius.card,
    border: `1px solid ${color.feltLine}`,
    color: color.chalk,
    background: color.feltRaised,
    cursor: "pointer",
    fontSize: "0.85rem",
  },
  btnSmall: {
    padding: "0.35rem 0.65rem",
    borderRadius: shape.radius.chip,
    border: `1px solid ${color.feltLine}`,
    color: color.chalk,
    background: color.feltLine,
    cursor: "pointer",
    fontSize: "0.75rem",
  },
  suggestionsContainer: {
    background: color.felt,
    padding: "1rem",
    borderRadius: shape.radius.card,
    margin: "1rem 0",
    border: `1px solid ${color.feltLine}`,
  },
  suggestionList: { display: "flex", flexDirection: "column", gap: 8, marginTop: 8 },
  suggestionCard: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "0.6rem 0.8rem",
    background: color.feltRaised,
    borderRadius: shape.radius.card,
  },
  tag: {
    fontFamily: font.mono,
    fontSize: "0.7rem",
    padding: "2px 6px",
    borderRadius: shape.radius.chip,
    background: color.feltLine,
    color: color.chalkDim,
    textTransform: "uppercase",
  },
  label: { fontSize: "0.8rem", fontFamily: font.mono, color: color.chalkDim },
  composerForm: {
    display: "flex",
    flexDirection: "column",
    gap: "1rem",
    marginTop: "1.25rem",
    background: color.felt,
    padding: "1.25rem",
    borderRadius: shape.radius.card,
    border: `1px solid ${color.feltLine}`,
  },
  formRow: { display: "flex", gap: "1rem", flexWrap: "wrap" },
  input: {
    padding: "0.65rem 0.85rem",
    borderRadius: shape.radius.card,
    border: `1px solid ${color.feltLine}`,
    background: color.feltRaised,
    color: color.chalk,
    fontFamily: font.ui,
    fontSize: "0.9rem",
  },
  select: {
    padding: "0.65rem 0.85rem",
    borderRadius: shape.radius.card,
    border: `1px solid ${color.feltLine}`,
    background: color.feltRaised,
    color: color.chalk,
    fontFamily: font.ui,
    fontSize: "0.85rem",
  },
  textarea: {
    padding: "0.65rem 0.85rem",
    borderRadius: shape.radius.card,
    border: `1px solid ${color.feltLine}`,
    background: color.feltRaised,
    color: color.chalk,
    fontFamily: font.ui,
    fontSize: "0.9rem",
    resize: "vertical",
  },
  promptItem: {
    padding: "0.75rem 1rem",
    background: color.felt,
    borderRadius: shape.radius.card,
    border: `1px solid ${color.feltLine}`,
  },
  chapterCard: {
    padding: "1.25rem",
    background: color.felt,
    borderRadius: shape.radius.card,
    border: `1px solid ${color.feltLine}`,
  },
  scriptBox: {
    marginTop: 8,
    padding: "0.75rem 1rem",
    background: color.feltRaised,
    borderRadius: shape.radius.well,
    maxHeight: 200,
    overflowY: "auto",
    fontSize: "0.85rem",
    lineHeight: 1.4,
  },
};
