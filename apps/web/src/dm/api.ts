import {
  ChapterScriptResponse,
  PlaceResponse,
  Prompt,
  RenderedChapterResponse,
  RulesResponse,
  SuggestionsResponse,
  SyncRepliesResponse,
  type ChapterVisibility,
  type HeardBy,
  type Moment,
  type Place,
  type PromptIntent,
  type PromptSuggestion,
  type ReadinessPreset,
  type ScriptLine,
} from "@bardcast/domain";
import { campaignPath, request } from "../request.js";

/** How well Bardcast must know the party before a chapter, for everyone in the campaign. */
export async function setReadinessApi(campaignId: string, readiness: ReadinessPreset): Promise<void> {
  await request(campaignPath(campaignId, "/rules"), RulesResponse, { method: "PUT", json: { readiness }, failed: "We couldn't save that. Try again." });
}

/** None, if we couldn't get any: they're only ideas. */
export async function fetchSuggestedPrompts(campaignId: string, characterIds: string[], options?: { story?: boolean }): Promise<PromptSuggestion[]> {
  const params = new URLSearchParams();
  for (const c of characterIds) params.append("character", c);
  if (options?.story) params.set("story", "true");
  return request(campaignPath(campaignId, `/suggested-prompts?${params.toString()}`), SuggestionsResponse).then(
    (r) => r.suggestions,
    () => [],
  );
}

export function syncCampaignApi(campaignId: string, did?: string): Promise<SyncRepliesResponse> {
  return request(campaignPath(campaignId, "/sync"), SyncRepliesResponse, { method: "POST", did });
}

export function publishPromptApi(
  params: {
    campaignId: string;
    title: string;
    scene?: string | undefined;
    audience?: string[] | undefined;
    intent?: PromptIntent | undefined;
    /** Who may hear the answers: everyone in the party, or only the DM. */
    heardBy: HeardBy;
  },
  did?: string,
): Promise<Prompt> {
  return request(campaignPath(params.campaignId, "/prompts"), Prompt, {
    method: "POST",
    json: {
      title: params.title,
      ...(params.scene ? { scene: params.scene } : {}),
      audience: params.audience ?? [],
      intent: params.intent ?? "story",
      heardBy: params.heardBy,
    },
    did,
  });
}

const chapterPath = (campaignId: string, chapterId: string, rest: string) =>
  campaignPath(campaignId, `/chapters/${encodeURIComponent(chapterId)}${rest}`);

export function draftChapterScriptApi(
  campaignId: string,
  characterIds: string[],
  options?: { directorNote?: string; visibility?: ChapterVisibility; actingDid?: string },
) {
  return request(campaignPath(campaignId, "/chapters"), ChapterScriptResponse, {
    method: "POST",
    json: {
      characterIds,
      mode: "script_only",
      visibility: options?.visibility ?? "dm_draft",
      ...(options?.directorNote ? { directorNote: options.directorNote } : {}),
    },
    did: options?.actingDid,
  });
}

export function updateChapterScriptApi(
  campaignId: string,
  chapterId: string,
  json: { title?: string; script?: ScriptLine[]; visibility?: ChapterVisibility },
  did?: string,
) {
  return request(chapterPath(campaignId, chapterId, "/script"), ChapterScriptResponse, { method: "PUT", json, did });
}

export function renderChapterAudioApi(
  campaignId: string,
  chapterId: string,
  options: { characterIds?: string[]; visibility?: ChapterVisibility; publishToAntiphony?: boolean; actingDid?: string } = {},
) {
  const { actingDid, ...json } = options;
  return request(chapterPath(campaignId, chapterId, "/render"), RenderedChapterResponse, { method: "POST", json, did: actingDid });
}

// --- Places: the tavern and the camp -----------------------------------------

/** What the DM can write or change about a moment. */
export type MomentDraft = Pick<Moment, "title" | "scene" | "audience" | "heardBy" | "spot">;

/** Every change answers with the place as it now stands. */
async function placeRequest(campaignId: string, method: "GET" | "POST" | "PUT" | "DELETE", path = "", json?: unknown): Promise<Place> {
  return (await request(campaignPath(campaignId, `/place${path}`), PlaceResponse, { method, json })).place;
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
