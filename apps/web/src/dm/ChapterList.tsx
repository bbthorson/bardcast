import { Button, Field, ShareButton } from "@bardcast/app-kit";
import { color, on } from "@bardcast/brand";
import { episodeMessage, type Chapter, type ScriptLine } from "@bardcast/domain";
import { useState } from "react";
import { updateChapterScriptApi, renderChapterAudioApi } from "./api.js";
import { Panel } from "./Panel.js";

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
      ? on.good
      : roll.outcome === "failure" || roll.outcome === "critical-failure"
        ? on.bad
        : on.text;
  return (
    <span
      className="ml-2 inline-block rounded-chip border border-on-line px-1.5 py-px font-mono text-note"
      style={{ color: toneColor }}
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
    <Panel title="Chapters">
      {chapters.length > 0 ? (
        <div className="flex flex-col gap-4">
          {chapters.map((ch: Chapter) => {
            const badgeTone =
              ch.status === "ready"
                ? { background: color.good, color: color.sheetWords }
                : ch.status === "script_ready"
                  ? { background: color.sheetWords, color: color.sheet }
                  : ch.status === "awaiting_input" || ch.status === "failed"
                    ? { background: color.sheetBad, color: color.sheet }
                    : {};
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
            <article key={ch.index} className="well">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
                    <span className="type-eyebrow">
                      Chapter {ch.index}
                      {ch.storyDate ? ` · ${ch.storyDate}` : ""}
                    </span>
                    {ch.seed !== undefined && (
                      <span className="type-meta">
                        seed {ch.seed}
                      </span>
                    )}
                    {spokenLines.length > 0 && (
                      <span className="type-meta">
                        {spokenLines.length} lines · {totalChars.toLocaleString()} chars ·{" "}
                        {ch.durationMs ? formatDurationMs(ch.durationMs) : `~${estMinutes} min`}
                      </span>
                    )}
                  </div>
                  <h3 className="type-h3 mt-1 mb-1.5">
                    {ch.title}
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {ch.visibility && (
                    <span className="tag">
                      {ch.visibility === "dm_draft" ? "DM draft" : "Party"}
                    </span>
                  )}
                  <span
                    className="tag" style={badgeTone}
                  >
                    {CHAPTER_STATUS[ch.status]}
                  </span>
                </div>
              </div>

              {/* Audio player if audio is rendered */}
              {ch.audioRef ? (
                <div className="mt-2.5 mb-3.5">
                  <audio controls src={ch.audioRef} className="w-full" />
                </div>
              ) : (
                <p className="type-muted my-1.5">
                  {ch.status === "script_ready"
                    ? "Script ready for review. Edit below if needed, then render audio."
                    : "No audio yet."}
                </p>
              )}

              {/* DM controls: edit script, render/re-render audio, release/hold */}
              {isOwner && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {!isEditing && ch.status !== "writing" && ch.status !== "rendering" && (
                    <Button
                      onClick={() => openScriptEditor(ch)}
                    >
                      Edit script
                    </Button>
                  )}
                  {canRender && (
                    <Button
                      disabled={isBusy}
                      onClick={() => void handleRenderAudio(ch)}
                    >
                      {renderingChapterIndex === ch.index
                        ? "Rendering…"
                        : ch.audioRef
                          ? "Re-render audio"
                          : "Render audio"}
                    </Button>
                  )}
                  {ch.status === "ready" && (
                    <Button
                      onClick={() => void handleToggleVisibility(ch)}
                    >
                      {ch.visibility === "dm_draft" ? "Release to party" : "Hold as draft"}
                    </Button>
                  )}
                </div>
              )}

              {ch.status === "ready" && ch.visibility !== "dm_draft" && (
                <ShareButton message={episodeMessage(campaignId, campaignTitle, ch)} look="tiny" className="mt-2" />
              )}

              {/* Inline script editor */}
              {isEditing && (
                <div className="mt-3 flex flex-col gap-2.5 border-t border-t-on-line px-0 pt-4 pb-0">
                  <Field label="Chapter title">
                    {(control) => <input {...control} type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="field-dense" />}
                  </Field>
                  <div className="flex max-h-90 flex-col gap-2 overflow-y-auto pr-1">
                    {editLines.map((line, li) => (
                      <div key={li} className="flex flex-col gap-1.5 border-b border-b-on-line p-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Who says line ${li + 1}`}
                            value={line.speaker}
                            onChange={(e) => {
                              const next = [...editLines];
                              next[li] = { ...line, speaker: e.target.value };
                              setEditLines(next);
                            }}
                            className="field-dense w-auto"
                          >
                            <option value="narrator">Narrator</option>
                            {characterIds.map((cid) => (
                              <option key={cid} value={cid}>
                                {nameById[cid] ?? "Someone who left"}
                              </option>
                            ))}
                            {line.speaker !== "narrator" && !characterIds.includes(line.speaker) && (
                              <option value={line.speaker}>{line.speaker}</option>
                            )}
                          </select>
                          <input
                            type="text"
                            aria-label={`How line ${li + 1} is said`}
                            placeholder="direction (optional)"
                            value={line.direction ?? ""}
                            onChange={(e) => {
                              const next = [...editLines];
                              next[li] = { ...line, direction: e.target.value };
                              setEditLines(next);
                            }}
                            className="field-dense w-auto grow basis-35"
                          />
                          <label className="type-muted inline-flex items-center gap-1 text-note">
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
                          <Button look="tinyQuiet"
                            onClick={() => setEditLines(editLines.filter((_, idx) => idx !== li))}
                          >
                            Remove
                          </Button>
                        </div>
                        <textarea
                          aria-label={`Line ${li + 1}`}
                          rows={2}
                          value={line.text}
                          onChange={(e) => {
                            const next = [...editLines];
                            next[li] = { ...line, text: e.target.value };
                            setEditLines(next);
                          }}
                          className="field-dense field-tall"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap justify-between gap-2">
                    <Button look="tiny"
                      onClick={() => setEditLines([...editLines, { speaker: "narrator", text: "" }])}
                    >
                      Add line
                    </Button>
                    <div className="flex gap-2">
                      <Button
                        disabled={isSavingScript}
                        onClick={() => setEditingChapterIndex(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        disabled={isSavingScript}
                        onClick={() => void handleSaveScript(ch)}
                      >
                        {isSavingScript ? "Saving…" : "Save script"}
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {/* Beats & dice rolls */}
              {((ch.beats && ch.beats.length > 0) || unpairedRolls.length > 0) && (
                <div className="mt-2">
                  <span className="type-muted text-note">What happened</span>
                  <ul className="mt-1.5 flex list-disc flex-col gap-1.5 pl-4.5 text-button-small text-on-dim">
                    {(ch.beats ?? []).map((b, bi) => {
                      const roll = ch.rollLog?.[bi];
                      const formatted = formatBeatLabel(b.summary, nameById);
                      return (
                        <li key={bi}>
                          <span>{formatted}</span>
                          {b.decisionNode && (
                            <span className="tag ml-1.5">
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
                <details className="mt-2.5 cursor-pointer" open={ch.status === "script_ready"}>
                  <summary className="type-muted">
                    Read script ({ch.script.length} lines)
                  </summary>
                  <div className="mt-2 max-h-63.25 overflow-y-auto border-t border-t-on-line pt-3 text-body">
                    {ch.script.map((line, li) =>
                      line.spoken === false ? (
                        <div
                          key={li}
                          className={`mb-1.5 font-mono text-note text-on-dim italic ${li > 0 ? "pt-1.5 border-t border-t-on-line" : "pt-0"}`}
                        >
                          {line.musicCue ? `[music: ${line.musicCue}]` : line.text}
                        </div>
                      ) : (
                        <div key={li} className="mb-1.5">
                          <span className="font-semibold text-on">
                            {line.speaker === "narrator" ? "Narrator" : (nameById[line.speaker] ?? "Someone who left")}:{" "}
                          </span>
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
            </article>
            );
          })}
        </div>
      ) : (
        <p className="type-muted">No chapters yet.</p>
      )}
    </Panel>
  );
}
