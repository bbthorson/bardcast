import { ORCHESTRATOR } from "@bardcast/app-kit";
import type {
  Campaign,
  CharacterProfile,
  Chapter,
  HeardBy,
  PromptIntent,
  ReadinessPreset,
  Moment,
  Place,
  Prompt,
  PromptAnswer,
  PromptWithAnswers,
  PartyReadiness,
  ScriptLine,
  ChapterVisibility,
} from "@bardcast/domain";

export interface PromptSuggestion {
  title: string;
  scene: string;
  characterId: string;
  intent: PromptIntent;
  rationale: string;
}

export interface RenderPlanSummary {
  spokenCount: number;
  totalCharacters: number;
  bySpeaker: Record<string, { segments: number; characters: number; voiceId?: string | undefined; modelId?: string | undefined }>;
}

export interface DmSession {
  did: string;
  handle?: string | undefined;
}

export interface CampaignSummary {
  id: string;
  campaign: Campaign;
}

export interface CampaignDetail {
  id: string;
  campaign: Campaign;
  chapters: Chapter[];
  party: Array<{ player: string; id: string; profile: CharacterProfile | null }>;
}

export interface PublishPromptParams {
  campaignId: string;
  title: string;
  scene?: string | undefined;
  audience?: string[] | undefined;
  intent?: PromptIntent | undefined;
  /** Who may hear the answers: everyone in the party, or only the DM. */
  heardBy: HeardBy;
  dmDid?: string | undefined;
}

export async function fetchSession(): Promise<DmSession | null> {
  try {
    const res = await fetch(`${ORCHESTRATOR}/atproto/session`, { credentials: "include" });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      authenticated?: boolean;
      did?: string;
      handle?: string;
      user?: { did?: string; handle?: string } | null;
    };
    const did = data.user?.did ?? (data.authenticated === false ? undefined : data.did);
    const handle = data.user?.handle ?? data.handle;
    return did ? { did, ...(handle ? { handle } : {}) } : null;
  } catch {
    return null;
  }
}

export async function fetchCampaigns(actingDid?: string): Promise<CampaignSummary[]> {
  const headers: Record<string, string> = {};
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  try {
    const res = await fetch(`${ORCHESTRATOR}/api/campaigns`, {
      headers,
      credentials: "include",
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { campaigns: CampaignSummary[] };
    return data.campaigns ?? [];
  } catch {
    return [];
  }
}

export async function fetchCampaignDetail(campaignId: string): Promise<CampaignDetail | null> {
  try {
    const res = await fetch(`${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}`, {
      credentials: "include",
    });
    if (!res.ok) return null;
    return (await res.json()) as CampaignDetail;
  } catch {
    return null;
  }
}

export async function fetchReadiness(
  campaignId: string,
  characterIds: string[],
): Promise<PartyReadiness | null> {
  const params = new URLSearchParams();
  for (const c of characterIds) params.append("character", c);
  try {
    const res = await fetch(
      `${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/readiness?${params.toString()}`,
      { credentials: "include" },
    );
    if (!res.ok) return null;
    return (await res.json()) as PartyReadiness;
  } catch {
    return null;
  }
}

/** How well Bardcast must know the party before a chapter, for everyone in the campaign. */
export async function setReadinessApi(campaignId: string, readiness: ReadinessPreset): Promise<void> {
  const res = await fetch(`${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/rules`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ readiness }),
  });
  if (!res.ok) throw new Error("We couldn't save that. Try again.");
}

export async function fetchPrompts(campaignId: string): Promise<PromptWithAnswers[]> {
  try {
    const res = await fetch(
      `${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/prompts`,
      { credentials: "include" },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { prompts: PromptWithAnswers[] };
    return data.prompts ?? [];
  } catch {
    return [];
  }
}

/** The recorded answers to a question. The links expire: fetch when the DM listens. */
export async function fetchAnswers(campaignId: string, promptUri: string): Promise<PromptAnswer[]> {
  const res = await fetch(
    `${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/answers?promptUri=${encodeURIComponent(promptUri)}`,
    { credentials: "include" },
  );
  if (!res.ok) throw new Error(`Couldn't load the answers (${res.status}).`);
  return ((await res.json()) as { answers: PromptAnswer[] }).answers;
}

/** Every secret the players have told this DM, newest first. The links expire: fetch again when the DM listens. */
export async function fetchSecrets(campaignId: string): Promise<PromptAnswer[]> {
  const res = await fetch(`${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/secrets`, { credentials: "include" });
  if (!res.ok) throw new Error(`Couldn't load the secrets (${res.status}).`);
  return ((await res.json()) as { secrets: PromptAnswer[] }).secrets;
}

export async function fetchSuggestedPrompts(
  campaignId: string,
  characterIds: string[],
  options?: { story?: boolean },
): Promise<PromptSuggestion[]> {
  const params = new URLSearchParams();
  for (const c of characterIds) params.append("character", c);
  if (options?.story) params.set("story", "true");
  try {
    const res = await fetch(
      `${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/suggested-prompts?${params.toString()}`,
      { credentials: "include" },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { suggestions: PromptSuggestion[] };
    return data.suggestions ?? [];
  } catch {
    return [];
  }
}

export async function createInviteApi(
  campaignId: string,
  actingDid?: string,
): Promise<{ code: string; campaignId: string }> {
  const headers: Record<string, string> = {};
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  const res = await fetch(`${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/invites`, {
    method: "POST",
    headers,
    credentials: "include",
  });
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string }) || {};
    throw new Error(err.message || "Failed to generate invite code");
  }
  return (await res.json()) as { code: string; campaignId: string };
}

export async function syncCampaignApi(
  campaignId: string,
  actingDid?: string,
): Promise<{ promptsChecked: number; charactersSynced: number }> {
  const headers: Record<string, string> = {};
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  const res = await fetch(`${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/sync`, {
    method: "POST",
    headers,
    credentials: "include",
  });
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string }) || {};
    throw new Error(err.message || "Failed to sync replies");
  }
  return (await res.json()) as { promptsChecked: number; charactersSynced: number };
}

export async function publishPromptApi(
  params: PublishPromptParams,
  actingDid?: string,
): Promise<Prompt> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  const res = await fetch(
    `${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(params.campaignId)}/prompts`,
    {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({
        title: params.title,
        ...(params.scene ? { scene: params.scene } : {}),
        audience: params.audience ?? [],
        intent: params.intent ?? "story",
        heardBy: params.heardBy,
        ...(params.dmDid ? { dmDid: params.dmDid } : {}),
      }),
    },
  );
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string }) || {};
    throw new Error(err.message || "Failed to publish prompt");
  }
  return (await res.json()) as Prompt;
}

export async function draftChapterScriptApi(
  campaignId: string,
  characterIds: string[],
  options?: {
    directorNote?: string;
    visibility?: ChapterVisibility;
    actingDid?: string;
  },
): Promise<{ chapter: Chapter; chapterId: string; renderPlan: RenderPlanSummary }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options?.actingDid) headers["X-Acting-Did"] = options.actingDid;
  const res = await fetch(
    `${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/chapters`,
    {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({
        characterIds,
        mode: "script_only",
        visibility: options?.visibility ?? "dm_draft",
        ...(options?.directorNote ? { directorNote: options.directorNote } : {}),
      }),
    },
  );
  if (res.status === 409) {
    const err = ((await res.json().catch(() => ({}))) as { error?: string }) || {};
    throw new Error(err.error === "not_ready" ? "The party is not ready yet" : "Readiness conflict");
  }
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string }) || {};
    throw new Error(err.message || "Failed to write chapter script");
  }
  return (await res.json()) as { chapter: Chapter; chapterId: string; renderPlan: RenderPlanSummary };
}

export async function updateChapterScriptApi(
  campaignId: string,
  chapterId: string,
  payload: { title?: string; script?: ScriptLine[]; visibility?: ChapterVisibility },
  actingDid?: string,
): Promise<{ chapter: Chapter; chapterId: string; renderPlan: RenderPlanSummary }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  const res = await fetch(
    `${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/chapters/${encodeURIComponent(chapterId)}/script`,
    {
      method: "PUT",
      headers,
      credentials: "include",
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string }) || {};
    throw new Error(err.message || "Failed to save chapter script");
  }
  return (await res.json()) as { chapter: Chapter; chapterId: string; renderPlan: RenderPlanSummary };
}

export async function renderChapterAudioApi(
  campaignId: string,
  chapterId: string,
  options?: {
    characterIds?: string[];
    visibility?: ChapterVisibility;
    publishToAntiphony?: boolean;
    actingDid?: string;
  },
): Promise<{ chapter: Chapter; chapterId: string }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options?.actingDid) headers["X-Acting-Did"] = options.actingDid;
  const res = await fetch(
    `${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/chapters/${encodeURIComponent(chapterId)}/render`,
    {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({
        ...(options?.characterIds ? { characterIds: options.characterIds } : {}),
        ...(options?.visibility ? { visibility: options.visibility } : {}),
        ...(options?.publishToAntiphony !== undefined ? { publishToAntiphony: options.publishToAntiphony } : {}),
      }),
    },
  );
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string }) || {};
    throw new Error(err.message || "Failed to render chapter audio");
  }
  return (await res.json()) as { chapter: Chapter; chapterId: string };
}

export async function fetchChapterRenderPlan(
  campaignId: string,
  chapterId: string,
): Promise<{ chapterId: string; renderPlan: RenderPlanSummary; estimatedSeconds: number } | null> {
  try {
    const res = await fetch(
      `${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/chapters/${encodeURIComponent(chapterId)}/plan`,
      { credentials: "include" },
    );
    if (!res.ok) return null;
    return (await res.json()) as { chapterId: string; renderPlan: RenderPlanSummary; estimatedSeconds: number };
  } catch {
    return null;
  }
}

export async function generateChapterApi(
  campaignId: string,
  characterIds: string[],
  options?: {
    directorNote?: string;
    actingDid?: string;
  },
): Promise<{ chapter: Chapter }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options?.actingDid) headers["X-Acting-Did"] = options.actingDid;
  const res = await fetch(
    `${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/chapters`,
    {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({
        characterIds,
        ...(options?.directorNote ? { directorNote: options.directorNote } : {}),
      }),
    },
  );
  if (res.status === 409) {
    const err = ((await res.json().catch(() => ({}))) as { error?: string }) || {};
    throw new Error(err.error === "not_ready" ? "The party is not ready yet" : "Readiness conflict");
  }
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string }) || {};
    throw new Error(err.message || "Failed to generate chapter");
  }
  return (await res.json()) as { chapter: Chapter };
}

// --- Places: the tavern and the camp -----------------------------------------

/** What the DM can write or change about a moment. */
export type MomentDraft = Pick<Moment, "title" | "scene" | "audience" | "heardBy" | "spot">;

/** Every change answers with the place as it now stands. The error message is written for people. */
async function placeRequest(campaignId: string, method: "GET" | "POST" | "PUT" | "DELETE", path = "", body?: unknown): Promise<Place> {
  const res = await fetch(`${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/place${path}`, {
    method,
    credentials: "include",
    ...(body !== undefined ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as { place?: Place; message?: string };
  if (!res.ok || !data.place) throw new Error(data.message ?? "That didn't go through. Try again.");
  return data.place;
}

export const placeApi = {
  load: (campaignId: string) => placeRequest(campaignId, "GET"),
  describe: (campaignId: string, change: { name?: string; aim?: string }) => placeRequest(campaignId, "PUT", "", change),
  draft: (campaignId: string) => placeRequest(campaignId, "POST", "/draft"),
  open: (campaignId: string) => placeRequest(campaignId, "POST", "/open"),
  add: (campaignId: string, moment: MomentDraft) => placeRequest(campaignId, "POST", "/moments", moment),
  change: (campaignId: string, id: string, change: Partial<MomentDraft> & { status?: Moment["status"] }) => placeRequest(campaignId, "PUT", `/moments/${encodeURIComponent(id)}`, change),
  remove: (campaignId: string, id: string) => placeRequest(campaignId, "DELETE", `/moments/${encodeURIComponent(id)}`),
  swap: (campaignId: string, id: string) => placeRequest(campaignId, "POST", `/moments/${encodeURIComponent(id)}/swap`),
};
