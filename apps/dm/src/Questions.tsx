import { HearAnswers, ShareButton } from "@bardcast/app-kit";
import { color } from "@bardcast/brand";
import { PromptIntent, questionMessage, type HeardBy, type PromptWithAnswers } from "@bardcast/domain";
import { useState } from "react";
import { fetchAnswers, fetchSuggestedPrompts, publishPromptApi, type PromptSuggestion } from "./api.js";
import { INTENT } from "./labels.js";
import { styles } from "./styles.js";

/** Asking the party: ideas for questions, writing one, and who has answered. */
export function Questions({
  campaignId,
  campaignTitle,
  prompts,
  suggestions,
  onSuggestions,
  characterIds,
  nameById,
  isOwner,
  actingDid,
  onStatus,
  onChanged,
}: {
  campaignId: string;
  campaignTitle: string;
  prompts: PromptWithAnswers[];
  suggestions: PromptSuggestion[];
  onSuggestions: (next: PromptSuggestion[]) => void;
  characterIds: string[];
  nameById: Record<string, string>;
  isOwner: boolean;
  actingDid: string | undefined;
  /** A line for the console's status bar. */
  onStatus: (text: string) => void;
  /** Something changed on the server: load the campaign again. */
  onChanged: () => Promise<void>;
}) {
  const [promptTitle, setPromptTitle] = useState("");
  const [promptScene, setPromptScene] = useState("");
  const [promptIntent, setPromptIntent] = useState<PromptIntent>("story");
  const [promptAudience, setPromptAudience] = useState<string>("all");
  // Until the DM picks: a question to the table is answered at the table, one to a single player stays between them.
  const [heardByChoice, setHeardByChoice] = useState<HeardBy | null>(null);
  const heardBy = heardByChoice ?? (promptAudience === "all" ? "party" : "dm");
  const [isPublishing, setIsPublishing] = useState(false);
  const [isLoadingStoryPrompts, setIsLoadingStoryPrompts] = useState(false);

  async function handlePublishPrompt(e: React.FormEvent) {
    e.preventDefault();
    if (!promptTitle.trim() || !campaignId) return;
    setIsPublishing(true);
    onStatus("Sending your question…");
    try {
      const audience = promptAudience === "all" ? [] : [promptAudience];
      await publishPromptApi(
        {
          campaignId: campaignId,
          title: promptTitle.trim(),
          scene: promptScene.trim() || undefined,
          intent: promptIntent,
          audience,
          heardBy,
        },
        actingDid,
      );
      setPromptTitle("");
      setPromptScene("");
      setHeardByChoice(null);
      onStatus("Sent. Your players can answer now. You can share it to your group from the list below.");
      await onChanged();
    } catch (err) {
      onStatus(`Couldn't send your question: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsPublishing(false);
    }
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

  async function handleSuggestStoryPrompts() {
    if (!campaignId || characterIds.length === 0) return;
    setIsLoadingStoryPrompts(true);
    onStatus("Asking the narrator for story prompts…");
    try {
      const next = await fetchSuggestedPrompts(campaignId, characterIds, { story: true });
      onSuggestions(next);
      onStatus(next.length > 0 ? `Loaded ${next.length} prompt suggestions.` : "No new prompt suggestions yet.");
    } catch (err) {
      onStatus(`Couldn't suggest prompts: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsLoadingStoryPrompts(false);
    }
  }

  return (
    <section style={styles.section}>
      <div style={styles.sectionHeader}>
        <div>
          <h2 style={styles.h2}>Ask the party</h2>
          <p style={{ ...styles.muted, margin: 0 }}>
            Players answer out loud. What they say shapes their characters and the next chapter.
          </p>
        </div>
        {isOwner && campaignId && (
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
              onChange={(e) => setPromptIntent(e.target.value as PromptIntent)}
              style={styles.select}
            >
              {PromptIntent.options.map((intent) => (
                <option key={intent} value={intent}>
                  {INTENT[intent][0]!.toUpperCase() + INTENT[intent].slice(1)}
                </option>
              ))}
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
              onChange={(e) => setHeardByChoice(e.target.value as HeardBy)}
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
            disabled={isPublishing || !promptTitle.trim() || !campaignId || !isOwner}
            style={{
              ...styles.btnSecondary,
              fontWeight: 600,
              opacity: isPublishing || !promptTitle.trim() || !campaignId || !isOwner ? 0.5 : 1,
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
              const share = isOwner && p.answers?.waiting.length ? questionMessage(campaignId, campaignTitle, p) : null;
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
                  <HearAnswers label="Hear the answers" load={() => fetchAnswers(campaignId, p.antiphonyPromptUri!)} nameOf={(id) => nameById[id]} buttonStyle={styles.btnSecondary} style={{ marginTop: 10 }} />
                )}
                {share && <ShareButton message={share} buttonStyle={styles.btnSmall} style={{ marginTop: 8 }} />}
              </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
