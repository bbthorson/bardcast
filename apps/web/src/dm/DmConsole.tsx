import { Button, Field, HearAnswers, Page, Sheet } from "@bardcast/app-kit";
import { voice } from "@bardcast/brand";
import {
  DEFAULT_READINESS,
  DELETED_KEPT_DAYS,
  READINESS_PRESETS,
  ReadinessPreset,
  type PartyReadiness,
  type PromptAnswer,
  type PromptWithAnswers,
  type CampaignDetail,
  type PromptSuggestion,
} from "@bardcast/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChapterList } from "./ChapterList.js";
import { CharacterCard } from "./CharacterCard.js";
import { Panel } from "./Panel.js";
import { PlaceSection } from "./PlaceSection.js";
import { Questions } from "./Questions.js";
import { INVITE_SHOWS } from "../components/InviteShows.js";
import { LeaveDialog } from "../components/campaign/LeaveDialog.js";
import { DeleteDialog } from "./DeleteDialog.js";
import { createInviteApi, fetchCampaignDetail, fetchCampaignPrompts, fetchPartyReadiness, fetchSecrets, letBackInApi, setEndedApi } from "../api.js";
import { memberName } from "../names.js";
import type { Table } from "../tables.js";
import { useMayHost } from "../hosting.js";
import { useLiveCampaign } from "../live.js";
import { path } from "../routes.js";
import { LoadFailed } from "../ui.js";
import { draftChapterScriptApi, fetchSuggestedPrompts, setReadinessApi, syncCampaignApi } from "./api.js";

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
  onDeleted,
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
  /** They've deleted the one they were looking at. */
  onDeleted: () => void;
}) {
  useEffect(() => onLeave, [onLeave]);
  const mayHost = useMayHost();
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
  const noteInput = useRef<HTMLInputElement>(null);

  // Invite panel state
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [isMintingInvite, setIsMintingInvite] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  /** Who's being taken out, while the DM makes sure. */
  const [removing, setRemoving] = useState<{ did: string; name: string } | null>(null);

  const [deleting, setDeleting] = useState(false);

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

  // Something happened: show it without a word, and leave what they're in the middle of alone.
  const looks = useRef(0);
  const lookAgain = useCallback(async () => {
    const look = ++looks.current;
    const cId = selectedCampaignId;
    const [detail, p, told] = await Promise.all([fetchCampaignDetail(cId), fetchCampaignPrompts(cId), fetchSecrets(cId).catch(() => null)]);
    const charIds = detail?.party.map((m) => m.id) ?? [];
    const r = charIds.length > 0 ? await fetchPartyReadiness(cId, charIds) : null;
    // A later look, or another campaign, has it by now.
    if (look !== looks.current || showing.current !== cId || !detail) return;
    setCampaignDetail(detail);
    setReadiness(r);
    setPrompts(p);
    if (told) setSecrets(told);
  }, [selectedCampaignId]);
  const showing = useRef(selectedCampaignId);
  useEffect(() => {
    showing.current = selectedCampaignId;
  }, [selectedCampaignId]);
  // What's on screen is still true if it can't be looked at again just now.
  useLiveCampaign(selectedCampaignId || null, () => void lookAgain().catch(() => undefined));

  const party = useMemo(() => campaignDetail?.party ?? [], [campaignDetail]);
  const characterIds = useMemo(() => party.map((p) => p.id), [party]);
  const nameById = useMemo(
    () => Object.fromEntries(party.map((p) => [p.id, memberName(p)])),
    [party],
  );
  const level = campaignDetail?.campaign.readiness ?? DEFAULT_READINESS;
  const runsIt = !campaignDetail || campaignDetail.campaign.dm === did;
  const ended = Boolean(campaignDetail?.campaign.endedAt);
  /** Nothing new is asked or made in one that's ended. */
  const isOwner = runsIt && !ended;
  const group = campaignDetail?.chat;
  const [changing, setChanging] = useState(false);

  /** Something about the campaign itself. */
  async function change(work: () => Promise<void>) {
    setChanging(true);
    try {
      await work();
      await refreshCampaign(selectedCampaignId);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setChanging(false);
    }
  }

  async function handleMintInvite() {
    if (!selectedCampaignId) return;
    setIsMintingInvite(true);
    setCopiedInvite(false);
    try {
      const code = await createInviteApi(selectedCampaignId, did);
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
    const url = window.location.origin + path.joinWith(inviteCode);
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
    noteInput.current?.focus();
  }

  if (failed && tables.length === 0) {
    return (
      <Page width="console">
        <LoadFailed what="your campaigns" onRetry={onRetry} />
      </Page>
    );
  }
  if (loading && tables.length === 0) {
    return (
      <Page width="console">
        <p className="type-muted">Loading…</p>
      </Page>
    );
  }

  return (
      <Page width="console">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex min-w-0 grow basis-80 flex-col gap-2">
            <p className="type-eyebrow">DM console</p>
            <h1 className="type-h1">{campaignDetail?.campaign.title ?? (selectedCampaignId ? "Your campaign" : "No campaigns yet")}</h1>
            {campaignDetail?.campaign.premise && <p className="type-muted">{campaignDetail.campaign.premise}</p>}
            {ended && <p className="type-muted text-on">This campaign has ended. Everyone in it can still listen.</p>}
            {campaignDetail && !runsIt && <p className="type-muted text-on">You're a player in this campaign, so you can look but not change anything here.</p>}
          </div>
          {campaigns.length > 1 && (
            <Field label="Campaign" className="max-w-full">
              {(control) => (
                <select {...control} value={selectedCampaignId} onChange={(e) => setPicked(e.target.value)} className="field-dense">
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.campaign.title}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
        </header>

        {!selectedCampaignId && (
          <Sheet className="mt-6 items-start">
            <p className="type-muted">{mayHost ? "Host one, then come back here to invite your players." : "You don't run a campaign. Hosting is by invitation for now."}</p>
            {mayHost && (
              <Button look="next" href={path.create}>
                {voice.host}
              </Button>
            )}
          </Sheet>
        )}

        {inviteCode && <p className="type-muted mt-3.5">{INVITE_SHOWS}</p>}
        {selectedCampaignId && (
          <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
            {campaignDetail && isOwner && inviteCode ? (
              <>
                <span className="font-mono text-button tracking-code">{inviteCode}</span>
                <Button look="sheet" onClick={() => void handleCopyInvite()}>
                  {copiedInvite ? "Copied link" : "Copy invite link"}
                </Button>
              </>
            ) : campaignDetail && isOwner && group?.admin ? (
              <Button look="sheet" onClick={() => void handleMintInvite()} disabled={isMintingInvite}>
                {isMintingInvite ? "Creating…" : "New invite link"}
              </Button>
            ) : null}
            <Button look="sheet" href={path.campaign(selectedCampaignId)}>
              View campaign
            </Button>
            {group && (
              <Button look="sheet" href={path.group(group.id)}>
                The group
              </Button>
            )}
            <Button look="quiet" onClick={() => void refreshCampaign(selectedCampaignId)}>
              Refresh
            </Button>
          </div>
        )}

        {status && (
          <div role="status" className="sticky top-3 z-2 mt-5 flex items-center justify-between gap-3 rounded-card border border-ground-faint surface-ground py-1.5 pr-2 pl-4 text-button-small shadow-sheet">
            <span className="min-w-0 wrap-anywhere">{status}</span>
            <Button look="tinyQuiet" onClick={() => setStatus("")}>
              Close
            </Button>
          </div>
        )}

        {removing && campaignDetail && (
          <LeaveDialog
            from={{ campaignId: campaignDetail.id }}
            name={campaignDetail.campaign.title}
            did={removing.did}
            removing={removing.name}
            onClose={() => setRemoving(null)}
            onDone={() => {
              setRemoving(null);
              void refreshCampaign(campaignDetail.id);
            }}
          />
        )}

        {deleting && campaignDetail && <DeleteDialog campaignId={campaignDetail.id} campaignTitle={campaignDetail.campaign.title} onClose={() => setDeleting(false)} onDone={onDeleted} />}

        {/* Readiness Gate Section */}
        <Panel
          title="Next chapter"
          note={ended ? undefined : readiness?.ready ? "Everyone's ready. You can make the next chapter." : "Waiting on answers from the party."}
          aside={
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                disabled={!selectedCampaignId || isSyncing || !isOwner}
                onClick={() => void handleSyncReplies()}
              >
                {isSyncing ? "Checking…" : "Check for answers"}
              </Button>
              {/* The Candle: single lit action when the gate is ready */}
              <Button
                look="next"
                disabled={!readiness?.ready || isGenerating || !isOwner}
                onClick={() => void handleGenerate()}
              >
                {isGenerating ? "Writing script…" : "Write chapter script"}
              </Button>
            </div>
          }
        >
          <div className="mb-4.5 flex flex-wrap gap-4">
            <Field label="How well to know them first" help={READINESS_PRESETS[level].about} className="grow basis-60">
              {(control) => (
                <select {...control} value={level} disabled={!isOwner || !campaignDetail} onChange={(e) => void handleReadinessLevel(e.target.value as ReadinessPreset)} className="field-dense">
                  {ReadinessPreset.options.map((preset) => (
                    <option key={preset} value={preset}>
                      {READINESS_PRESETS[preset].label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {isOwner && selectedCampaignId && (
              <Field label="Note for this chapter" optional className="grow-2 basis-70">
                {(control) => (
                  <input
                    {...control}
                    ref={noteInput}
                    type="text"
                    maxLength={MAX_NOTE}
                    placeholder="End on a cliffhanger at the bridge"
                    value={directorNote}
                    onChange={(e) => setDirectorNote(e.target.value)}
                    disabled={isGenerating}
                    className="field-dense"
                  />
                )}
              </Field>
            )}
          </div>

          {characterIds.length === 0 ? (
            <p className="type-muted">{group && group.name !== campaignDetail?.campaign.title ? "No players yet. Everyone in the group can see it and join." : "No players yet. Make an invite link above and send it to them."}</p>
          ) : readiness ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(--spacing(62.5),100%),1fr))] gap-3.5">
              {Object.entries(readiness.perCharacter).map(([id, r]) => {
                const player = party.find((m) => m.id === id)?.player;
                const name = nameById[id] ?? "a player";
                return (
                  <CharacterCard
                    key={id}
                    id={id}
                    campaignId={selectedCampaignId}
                    displayName={name}
                    r={r}
                    onRemove={runsIt && player && player !== did ? () => setRemoving({ did: player, name }) : undefined}
                  />
                );
              })}
            </div>
          ) : (
            <p className="type-muted">Loading the party…</p>
          )}
        </Panel>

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
        {runsIt && (secrets === null || secrets.length > 0) && (
          <Panel
            title="Told only to you"
            note={
              secrets === null
                ? "We couldn't check for secrets. Refresh to try again."
                : "Secrets from your players. Use them or don't: they stay out of the episode unless you add them to the chapter note."
            }
          >
            {secrets !== null && (
              <HearAnswers
                key={selectedCampaignId}
                label={secrets.length === 1 ? "Hear the secret" : `Hear ${secrets.length} secrets`}
                count={secrets.length}
                load={() => fetchSecrets(selectedCampaignId)}
                nameOf={(id) => nameById[id]}
                extra={({ transcript }, name) =>
                  transcript && isOwner && (
                    <Button className="mt-1" onClick={() => addSecretToNote(name, transcript)}>
                      Add to the chapter note
                    </Button>
                  )
                }
              />
            )}
          </Panel>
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

        {runsIt && campaignDetail?.removed && (
          <Panel title="Taken out" note="They can't join this campaign again unless you let them.">
            {campaignDetail.removed.map((r) => (
              <div key={r.did} className="flex items-center justify-between gap-3">
                <span className="min-w-0 wrap-anywhere">{r.name ?? "Someone who left"}</span>
                <Button disabled={changing} onClick={() => void change(() => letBackInApi(campaignDetail.id, r.did))}>
                  Let them back in
                </Button>
              </div>
            ))}
          </Panel>
        )}

        {runsIt && campaignDetail && (
          <Panel
            title={ended ? "Open this campaign again" : "End this campaign"}
            note={ended ? "Everyone in it can talk and answer again." : "Everyone keeps what's been said and told, to listen to. Nobody can add to it. You can open it again."}
          >
            <Button className="self-start" disabled={changing} onClick={() => void change(() => setEndedApi(campaignDetail.id, !ended))}>
              {changing ? "One moment…" : ended ? "Open it again" : "End campaign"}
            </Button>
          </Panel>
        )}

        {runsIt && campaignDetail && (
          <Panel title="Delete this campaign" note={`It goes for everyone in it. You can bring it back for ${DELETED_KEPT_DAYS} days.`}>
            <Button look="danger" className="self-start" onClick={() => setDeleting(true)}>
              Delete campaign
            </Button>
          </Panel>
        )}
      </Page>
  );
}
