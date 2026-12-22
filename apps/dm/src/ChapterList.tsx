import { ShareButton } from "@bardcast/app-kit";
import { color, font, shape } from "@bardcast/brand";
import { episodeMessage, type Chapter, type ScriptLine } from "@bardcast/domain";
import { useState } from "react";
import { updateChapterScriptApi, renderChapterAudioApi } from "./api.js";
import { styles } from "./styles.js";

const CHAPTER_STATUS: Record<Chapter["status"], string> = {
  drafting: "draft",
  writing: "being written",
  script_ready: "script ready",
  rendering: "recording voices",
  awaiting_input: "waiting on the party",
  ready: "ready",
  failed: "didn't finish",
};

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

/** The chapters: read and edit the script, voice it, and release it to the party. */
export function ChapterList({
  campaignId,
  campaignTitle,
  chapters,
  characterIds,
  nameById,
  isOwner,
  actingDid,
  onStatus,
  onChanged,
}: {
  campaignId: string;
  campaignTitle: string;
  chapters: Chapter[];
  characterIds: string[];
  nameById: Record<string, string>;
  isOwner: boolean;
  actingDid: string | undefined;
  /** A line for the console's status bar. */
  onStatus: (text: string) => void;
  /** Something changed on the server: load the campaign again. */
  onChanged: () => Promise<void>;
}) {
  const [renderingChapterIndex, setRenderingChapterIndex] = useState<number | null>(null);
  const [editingChapterIndex, setEditingChapterIndex] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editLines, setEditLines] = useState<ScriptLine[]>([]);
  const [isSavingScript, setIsSavingScript] = useState(false);

  function openScriptEditor(ch: Chapter) {
    setEditingChapterIndex(ch.index);
    setEditTitle(ch.title);
    setEditLines(ch.script.map((line) => ({ ...line })));
  }

  async function handleSaveScript(ch: Chapter) {
    if (!campaignId) return;
    const chapterId = `chapter.${campaignId}.${ch.index}`;
    setIsSavingScript(true);
    onStatus(`Saving script for Chapter ${ch.index}…`);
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
        campaignId,
        chapterId,
        { title: editTitle.trim() || ch.title, script: cleaned },
        actingDid,
      );
      setEditingChapterIndex(null);
      onStatus(
        `Saved Chapter ${ch.index} (${renderPlan.spokenCount} spoken lines, ${renderPlan.totalCharacters.toLocaleString()} chars).`,
      );
      await onChanged();
    } catch (err) {
      onStatus(`Couldn't save script: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSavingScript(false);
    }
  }

  async function handleRenderAudio(ch: Chapter) {
    if (!campaignId) return;
    const chapterId = `chapter.${campaignId}.${ch.index}`;
    setRenderingChapterIndex(ch.index);
    onStatus(`Rendering voices for “${ch.title}”…`);
    try {
      const { chapter } = await renderChapterAudioApi(campaignId, chapterId, {
        characterIds,
        visibility: ch.visibility ?? "dm_draft",
        ...(actingDid ? { actingDid } : {}),
      });
      const dur = chapter.durationMs ? ` (${formatDurationMs(chapter.durationMs)})` : "";
      onStatus(`Audio ready for “${chapter.title}”${dur}.`);
      await onChanged();
    } catch (err) {
      onStatus(`Couldn't render audio: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRenderingChapterIndex(null);
    }
  }

  async function handleToggleVisibility(ch: Chapter) {
    if (!campaignId) return;
    const chapterId = `chapter.${campaignId}.${ch.index}`;
    const nextVis = ch.visibility === "dm_draft" ? "party" : "dm_draft";
    onStatus(nextVis === "party" ? `Releasing “${ch.title}” to the party…` : `Holding “${ch.title}” as DM draft…`);
    try {
      await updateChapterScriptApi(campaignId, chapterId, { visibility: nextVis }, actingDid);
      onStatus(nextVis === "party" ? `“${ch.title}” is now live for the party.` : `“${ch.title}” is held as a DM draft.`);
      await onChanged();
    } catch (err) {
      onStatus(`Couldn't update visibility: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return (
    <section style={styles.section}>
      <h2 style={styles.h2}>Chapters</h2>

      {chapters.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {chapters.map((ch: Chapter) => {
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

              {ch.status === "ready" && ch.visibility !== "dm_draft" && (
                <ShareButton message={episodeMessage(campaignId, campaignTitle, ch)} buttonStyle={styles.btnSmall} style={{ marginTop: 8 }} />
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
  );
}
