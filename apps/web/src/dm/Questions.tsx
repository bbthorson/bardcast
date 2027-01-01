import { Button, Field, HearAnswers, ShareButton } from "@bardcast/app-kit";
import { PromptIntent, questionMessage, type HeardBy, type PromptSuggestion, type PromptWithAnswers } from "@bardcast/domain";
import { useState } from "react";
import { fetchAnswers } from "../api.js";
import { fetchSuggestedPrompts, publishPromptApi } from "./api.js";
import { INTENT } from "./labels.js";
import { Panel } from "./Panel.js";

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
    <Panel
      title="Ask the party"
      note="Players answer out loud. What they say shapes their characters and the next chapter."
      aside={
        isOwner &&
        campaignId && (
          <Button disabled={isLoadingStoryPrompts || characterIds.length === 0} onClick={() => void handleSuggestStoryPrompts()}>
            {isLoadingStoryPrompts ? "Thinking…" : "Suggest story prompts"}
          </Button>
        )
      }
    >
      {/* Suggestions from the loop */}
      {suggestions.length > 0 && (
        <div className="mb-5">
          <span className="type-label">Suggested questions</span>
          <div className="mt-2 flex flex-col gap-2.5">
            {suggestions.map((s, idx) => (
              <div key={idx} className="well flex flex-wrap items-center justify-between gap-3">
                <div className="grow basis-60">
                  <span className="tag">{INTENT[s.intent]}</span>
                  {s.characterId && (
                    <span className="tag ml-1.5">for {nameById[s.characterId] ?? s.characterId}</span>
                  )}
                  <p className="mt-1.5 mb-0.5 font-medium">{s.title}</p>
                  <p className="type-muted text-note">{s.rationale}</p>
                </div>
                <Button look="tiny" onClick={() => applySuggestion(s)}>
                  Use this
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Prompt composer form */}
      <form onSubmit={(e) => void handlePublishPrompt(e)} className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-4">
          <Field label="Question" className="grow-2 basis-70">
            {(control) => <input
              {...control}
              type="text"
              placeholder="What memory made you swear never to back down?"
              value={promptTitle}
              onChange={(e) => setPromptTitle(e.target.value)}
              required
              className="field-dense"
            />}
          </Field>

          <Field label="Who it's for" className="grow basis-40">
            {(control) => <select
              {...control}
              value={promptAudience}
              onChange={(e) => setPromptAudience(e.target.value)}
              className="field-dense"
            >
              <option value="all">Whole party</option>
              {characterIds.map((cId) => (
                <option key={cId} value={cId}>
                  {nameById[cId] ?? cId}
                </option>
              ))}
            </select>}
          </Field>

          <Field label="What it's for" className="grow basis-40">
            {(control) => <select
              {...control}
              value={promptIntent}
              onChange={(e) => setPromptIntent(e.target.value as PromptIntent)}
              className="field-dense"
            >
              {PromptIntent.options.map((intent) => (
                <option key={intent} value={intent}>
                  {INTENT[intent][0]!.toUpperCase() + INTENT[intent].slice(1)}
                </option>
              ))}
            </select>}
          </Field>
        </div>

        <Field label="Set the scene" optional>
          {(control) => <textarea
            {...control}
            placeholder="It's past midnight, and the lantern is still warm."
            value={promptScene}
            onChange={(e) => setPromptScene(e.target.value)}
            rows={2}
            className="field-dense field-tall"
          />}
        </Field>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <Field
            label="Who can hear the answers"
            help={`${heardBy === "dm" ? "What they say stays out of the episode, unless you put it in the chapter note. " : ""}Players see this choice before they record, and it can't be changed later.`}
            className="grow basis-65"
          >
            {(control) => <select
              {...control}
              value={heardBy}
              onChange={(e) => setHeardByChoice(e.target.value as HeardBy)}
              className="field-dense"
            >
              <option value="party">The whole party</option>
              <option value="dm">Only me</option>
            </select>}
          </Field>
          <Button
            type="submit"
            disabled={isPublishing || !promptTitle.trim() || !campaignId || !isOwner}
          >
            {isPublishing ? "Sending…" : "Send question"}
          </Button>
        </div>
      </form>

      {/* Published Prompts Log */}
      {prompts.length > 0 && (
        <div className="mt-5">
          <span className="type-label">Questions sent ({prompts.length})</span>
          <div className="mt-2 flex flex-col gap-2">
            {prompts.map((p, i) => {
              const share = isOwner && p.answers?.waiting.length ? questionMessage(campaignId, campaignTitle, p) : null;
              return (
              <div key={i} className="well">
                <div className="flex items-baseline justify-between gap-2.5">
                  <span className="text-button-small font-medium">{p.title}</span>
                  <span className="tag">{INTENT[p.intent]}</span>
                </div>
                {p.scene && <p className="type-muted mt-1">{p.scene}</p>}
                <span className="type-muted mt-1 block text-note">
                  {new Date(p.createdAt).toLocaleString()} · for{" "}
                  {p.audience && p.audience.length > 0
                    ? p.audience.map((u) => nameById[u.replace(/^at:\/\//, "")] ?? "someone who left").join(", ")
                    : "the whole party"}
                  {p.answers && p.answers.answered.length + p.answers.waiting.length > 0 && (
                    <>
                      {" · "}
                      <span className={p.answers.waiting.length === 0 ? "text-on-good" : "text-on"}>
                        {p.answers.waiting.length === 0
                          ? "everyone's answered"
                          : `${p.answers.answered.length} of ${p.answers.answered.length + p.answers.waiting.length} answered, waiting on ${p.answers.waiting.map((id) => nameById[id] ?? "a new player").join(", ")}`}
                      </span>
                    </>
                  )}
                  {p.heardBy === "party" ? " · the party can hear" : " · only you can hear"}
                </span>
                {p.antiphonyPromptUri && (!p.answers || p.answers.answered.length > 0) && (
                  <HearAnswers label="Hear the answers" count={p.answers?.answered.length} load={() => fetchAnswers(campaignId, p.antiphonyPromptUri!)} nameOf={(id) => nameById[id]} className="mt-2.5" />
                )}
                {share && <ShareButton message={share} look="tiny" className="mt-2" />}
              </div>
              );
            })}
          </div>
        </div>
      )}
    </Panel>
  );
}
