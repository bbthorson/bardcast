import { HearAnswers } from "@bardcast/app-kit";
import { font, on } from "@bardcast/brand";
import {
  DEFAULT_READINESS,
  READINESS_PRESETS,
  ReadinessPreset,
  type PartyReadiness,
  type PromptAnswer,
  type PromptWithAnswers,
} from "@bardcast/domain";
import { useEffect, useState, useCallback, useMemo } from "react";
import { ChapterList } from "./ChapterList.js";
import { CharacterCard } from "./CharacterCard.js";
import { PlaceSection } from "./PlaceSection.js";
import { Questions } from "./Questions.js";
import { fetchCampaignDetail, fetchCampaignPrompts, fetchPartyReadiness, fetchSecrets, type CampaignDetail } from "../api.js";
import type { Table } from "../tables.js";
import { LoadFailed } from "../ui.js";
import { createInviteApi, draftChapterScriptApi, fetchSuggestedPrompts, setReadinessApi, syncCampaignApi, type PromptSuggestion } from "./api.js";
import { styles } from "./styles.js";

/** The longest chapter note the server takes. */
const MAX_NOTE = 2000;
const COULDNT_LOAD = "We couldn't load this campaign. Check your connection, then refresh.";

/**
 * The DM's side of a campaign, at /dm: invites, how ready the party is, writing
 * the next chapter, the place they're in, questions, secrets, and the chapters
 * themselves. Loaded only when someone opens it, so players never download it.
 */
export default function DmConsole({
  did,
  campaign,
  tables,
  loading,
  failed,
  onRetry,
  onLeave,
}: {
  did: string;
  /** The one the address names. */
  campaign: string | null;
  tables: Table[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  /** What they changed here matters to the pages they go back to. */
  onLeave: () => void;
}) {
  useEffect(() => onLeave, [onLeave]);
  // The ones they run first.
  const campaigns = useMemo(() => [...tables].sort((a, b) => Number(b.isDm) - Number(a.isDm)), [tables]);
  const [picked, setPicked] = useState(campaign);
  const selectedCampaignId = (campaigns.find((c) => c.id === picked) ?? campaigns[0])?.id ?? "";
  const [campaignDetail, setCampaignDetail] = useState<CampaignDetail | null>(null);
  const [readiness, setReadiness] = useState<PartyReadiness | null>(null);
  const [prompts, setPrompts] = useState<PromptWithAnswers[]>([]);
  const [suggestions, setSuggestions] = useState<PromptSuggestion[]>([]);
  /** Null when they couldn't be read, which isn't the same as none. */
  const [secrets, setSecrets] = useState<PromptAnswer[] | null>([]);
  const [status, setStatus] = useState<string>("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [directorNote, setDirectorNote] = useState("");

  // Invite panel state
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [isMintingInvite, setIsMintingInvite] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const fetchCampaignState = useCallback(async (cId: string) => {
    const [detail, p, told] = await Promise.all([fetchCampaignDetail(cId), fetchCampaignPrompts(cId), fetchSecrets(cId).catch(() => null)]);
    const charIds = detail?.party.map((m) => m.id) ?? [];
    const [r, s] = charIds.length > 0 ? await Promise.all([fetchPartyReadiness(cId, charIds), fetchSuggestedPrompts(cId, charIds)]) : [null, []];
    return { detail, readiness: r, prompts: p, suggestions: s, secrets: told };
  }, []);

  // Refresh current campaign data
  const refreshCampaign = useCallback(
    async (cId: string) => {
      if (!cId) return;
      setStatus("Refreshing…");
      const next = await fetchCampaignState(cId).catch(() => null);
      if (!next) return setStatus(COULDNT_LOAD);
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
    const loadingIt = fetchCampaignState(selectedCampaignId).catch(() => null);
    void loadingIt.then((next) => {
      if (cancelled) return;
      if (!next) return setStatus(COULDNT_LOAD);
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
  const level = campaignDetail?.campaign.readiness ?? DEFAULT_READINESS;
  const isOwner = !campaignDetail || campaignDetail.campaign.dm === did;

  async function handleMintInvite() {
    if (!selectedCampaignId) return;
    setIsMintingInvite(true);
    setCopiedInvite(false);
    try {
      const { code } = await createInviteApi(selectedCampaignId, did);
      setInviteCode(code);
      setStatus("");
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
      const res = await syncCampaignApi(selectedCampaignId, did);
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

  async function handleReadinessLevel(next: ReadinessPreset) {
    try {
      await setReadinessApi(selectedCampaignId, next);
      await refreshCampaign(selectedCampaignId);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleGenerate() {
    if (!readiness?.ready || characterIds.length === 0) return;
    setIsGenerating(true);
    setStatus("Writing the chapter script…");
    try {
      const { chapter, renderPlan } = await draftChapterScriptApi(selectedCampaignId, characterIds, {
        ...(directorNote.trim() ? { directorNote: directorNote.trim() } : {}),
        visibility: "dm_draft",
        actingDid: did,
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

  if (failed && tables.length === 0) {
    return (
      <div style={styles.page}>
        <LoadFailed what="your campaigns" onRetry={onRetry} />
      </div>
    );
  }
  if (loading && tables.length === 0) {
    return (
      <div style={styles.page}>
        <p style={styles.muted}>Loading…</p>
      </div>
    );
  }

  return (
      <div style={styles.page}>
        <header style={styles.header}>
          <div style={{ flex: "1 1 320px", minWidth: 0 }}>
            <span style={styles.eyebrow}>DM console</span>
            <h1 style={styles.h1}>{campaignDetail?.campaign.title ?? (selectedCampaignId ? "Your campaign" : "No campaigns yet")}</h1>
            {campaignDetail?.campaign.premise && <p style={{ ...styles.muted, margin: 0 }}>{campaignDetail.campaign.premise}</p>}
            {campaignDetail && !isOwner && <p style={{ ...styles.muted, color: on.bad, margin: "6px 0 0" }}>You're a player in this campaign, so you can look but not change anything here.</p>}
          </div>
          {campaigns.length > 1 && (
            <label style={{ ...styles.label, display: "flex", flexDirection: "column", gap: 6, maxWidth: "100%" }}>
              Campaign
              <select value={selectedCampaignId} onChange={(e) => setPicked(e.target.value)} style={styles.select}>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.campaign.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </header>

        {!selectedCampaignId && (
          <div style={styles.section}>
            <p style={{ ...styles.muted, margin: "0 0 14px" }}>Start one, then come back here to invite your players.</p>
            <a href="/campaigns/new" style={{ ...styles.candleBtn, textDecoration: "none" }}>
              Start a campaign
            </a>
          </div>
        )}

        {selectedCampaignId && (
          <div style={{ ...styles.row, marginTop: 14 }}>
            {campaignDetail && isOwner && inviteCode ? (
              <>
                <span style={{ fontFamily: font.mono, fontSize: 17, letterSpacing: "0.12em" }}>{inviteCode}</span>
                <button style={styles.btnSecondary} onClick={() => void handleCopyInvite()}>
                  {copiedInvite ? "Copied link" : "Copy invite link"}
                </button>
              </>
            ) : campaignDetail && isOwner ? (
              <button style={styles.btnSecondary} onClick={() => void handleMintInvite()} disabled={isMintingInvite}>
                {isMintingInvite ? "Creating…" : "New invite link"}
              </button>
            ) : null}
            <a href={`/campaigns/${encodeURIComponent(selectedCampaignId)}`} style={{ ...styles.btnSecondary, textDecoration: "none" }}>
              View campaign
            </a>
            <button style={styles.btnQuiet} onClick={() => void refreshCampaign(selectedCampaignId)}>
              Refresh
            </button>
          </div>
        )}

        {status && (
          <div role="status" style={styles.statusBar}>
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{status}</span>
            <button style={styles.btnQuiet} onClick={() => setStatus("")}>
              Close
            </button>
          </div>
        )}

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
              <label style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 10, fontSize: 15, color: on.dim }}>
                How well to know them first
                <select
                  value={level}
                  disabled={!isOwner || !campaignDetail}
                  aria-describedby="readiness-note"
                  onChange={(e) => void handleReadinessLevel(e.target.value as ReadinessPreset)}
                  style={{ ...styles.select }}
                >
                  {ReadinessPreset.options.map((preset) => (
                    <option key={preset} value={preset}>
                      {READINESS_PRESETS[preset].label}
                    </option>
                  ))}
                </select>
              </label>
              <p id="readiness-note" style={{ ...styles.muted, margin: "6px 0 0", fontSize: 13 }}>
                {READINESS_PRESETS[level].about}
              </p>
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

        {isOwner && campaignDetail && (
          <PlaceSection
            key={`${campaignDetail.id}/${campaignDetail.chapters.length}`}
            campaignId={campaignDetail.id}
            party={party}
            onOpened={() => void refreshCampaign(campaignDetail.id)}
          />
        )}

        {/* Ask the party: Compose & Suggestions */}
        <Questions
          key={`questions/${selectedCampaignId}`}
          campaignId={selectedCampaignId}
          campaignTitle={campaignDetail?.campaign.title ?? ""}
          prompts={prompts}
          suggestions={suggestions}
          onSuggestions={setSuggestions}
          characterIds={characterIds}
          nameById={nameById}
          isOwner={isOwner}
          actingDid={did}
          onStatus={setStatus}
          onChanged={() => refreshCampaign(selectedCampaignId)}
        />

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
                  nameOf={(id) => nameById[id]}
                  buttonStyle={styles.btnSecondary}
                  style={{ marginTop: 10 }}
                  extra={({ transcript }, name) =>
                    transcript && (
                      <button type="button" style={{ ...styles.btnSecondary, marginTop: 4 }} onClick={() => addSecretToNote(name, transcript)}>
                        Add to the chapter note
                      </button>
                    )
                  }
                />
              </>
            )}
          </section>
        )}

        {/* Chronicle / Chapters Section */}
        <ChapterList
          key={`chapters/${selectedCampaignId}`}
          campaignId={selectedCampaignId}
          campaignTitle={campaignDetail?.campaign.title ?? ""}
          chapters={campaignDetail?.chapters ?? []}
          characterIds={characterIds}
          nameById={nameById}
          isOwner={isOwner}
          actingDid={did}
          onStatus={setStatus}
          onChanged={() => refreshCampaign(selectedCampaignId)}
        />
      </div>
  );
}
