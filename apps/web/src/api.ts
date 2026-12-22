import { ORCHESTRATOR } from "@bardcast/app-kit";
import type {
  AlertKind,
  Campaign,
  CampaignAction,
  CharacterProfile,
  CampaignSeat,
  CharacterSheet,
  BehaviorModel,
  PlayedSeat,
  VoiceProfile,
  PromptAnswer,
  Failure,
  FailureKind,
  PromptIntent,
  PromptWithAnswers,
  PartyReadiness,
  PlaceForPlayer,
  Chapter,
  RpgActorProfile,
  RpgActorImportDraft,
  SealImprint,
  SrdClass,
} from "@bardcast/domain";

/**
 * GET JSON. Null means the server says it isn't there, or isn't yours to see
 * (403/404). Anything else that goes wrong throws, so a screen can say so
 * instead of showing an empty state.
 */
async function read<T>(path: string, actingDid?: string): Promise<T | null> {
  const res = await fetch(`${ORCHESTRATOR}${path}`, {
    ...(actingDid ? { headers: { "X-Acting-Did": actingDid } } : {}),
    credentials: "include",
  });
  if (res.status === 403 || res.status === 404) return null;
  if (!res.ok) throw new Error(`Couldn't load ${path} (${res.status}).`);
  return (await res.json()) as T;
}

async function send(method: "POST" | "DELETE", path: string, body: unknown = {}): Promise<Response> {
  const res = await fetch(`${ORCHESTRATOR}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path} failed (${res.status}).`);
  return res;
}

export interface CreateCampaignParams {
  title: string;
  premise?: string;
  calendar?: string;
}

export interface CampaignSummary {
  id: string;
  campaign: Campaign;
}

export interface CampaignDetail {
  id: string;
  campaign: Campaign;
  chapters: Chapter[];
  /** Each player, and their character at this table (keyed by their DID if they haven't brought one). */
  party: Array<{ player: string; id: string; profile: CharacterProfile | null; imprint?: SealImprint | null }>;
  /** What the DM's voice pressed into their seal, if they've pressed one. */
  dmImprint?: SealImprint | null;
  /** The last chapter (by index) the signed-in player has played; 0 for none. */
  heardThrough?: number;
}

export interface CharacterActionEntry {
  uri: string;
  action: CampaignAction;
  chapterTitle?: string;
  storyDate?: string;
}

export interface CharacterDetailResponse {
  characterId: string;
  profile: CharacterProfile;
  /** The player's own sheet, the same at every table. */
  sheet: CharacterSheet | null;
  /** This campaign's seat: the sheet as played here, and what replies here taught us. */
  seat: CampaignSeat | null;
  /** Derived combat/sheet numbers as played at this table. */
  played?: PlayedSeat | null;
  behavior: BehaviorModel | null;
  voice: VoiceProfile | null;
  /** What their player's voice pressed into their seal. */
  imprint?: SealImprint | null;
  /** Append-only campaign actions involving this character. */
  actions?: CharacterActionEntry[];
}

export async function fetchUserCampaigns(actingDid?: string): Promise<CampaignSummary[]> {
  return (await read<{ campaigns: CampaignSummary[] }>("/api/campaigns", actingDid))?.campaigns ?? [];
}

export async function createCampaignApi(
  params: CreateCampaignParams,
  actingDid?: string,
): Promise<{ id: string; campaign: Campaign }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  const res = await fetch(`${ORCHESTRATOR}/api/campaigns`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string }) || {};
    throw new Error(err.message || "Failed to create campaign");
  }
  return (await res.json()) as { id: string; campaign: Campaign };
}

export async function createInviteApi(
  campaignId: string,
  actingDid?: string,
): Promise<{ code: string }> {
  const headers: Record<string, string> = {};
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  const res = await fetch(`${ORCHESTRATOR}/api/campaigns/${campaignId}/invites`, {
    method: "POST",
    headers,
    credentials: "include",
  });
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string }) || {};
    throw new Error(err.message || "Failed to create invite");
  }
  return (await res.json()) as { code: string };
}

export interface InvitePreview {
  campaignId: string;
  title: string;
  startingLevel: number;
  /** The DM's note to players choosing who to bring. */
  characterGuidance?: string;
}

/** Where an invite leads, before joining. Null when the code isn't one. */
export async function fetchInvite(code: string, actingDid?: string): Promise<InvitePreview | null> {
  const headers: Record<string, string> = {};
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  const res = await fetch(`${ORCHESTRATOR}/api/invites/${encodeURIComponent(code)}`, { headers, credentials: "include" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("We couldn't check that invite. Try again in a moment.");
  return (await res.json()) as InvitePreview;
}

export interface MyCharacter {
  id: string;
  profile: CharacterProfile;
  level: number;
  sheet: CharacterSheet;
}

/** The signed-in player's characters that can take a seat. */
export async function fetchMyCharacters(actingDid?: string): Promise<MyCharacter[]> {
  const headers: Record<string, string> = {};
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  const res = await fetch(`${ORCHESTRATOR}/api/characters`, { headers, credentials: "include" });
  if (!res.ok) throw new Error("We couldn't load your characters. Try again in a moment.");
  return ((await res.json()) as { characters: MyCharacter[] }).characters;
}

export async function joinCampaignApi(
  code: string,
  actingDid?: string,
  characterId?: string,
): Promise<{ campaignId: string; campaign: Campaign; characterId?: string }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  const res = await fetch(`${ORCHESTRATOR}/api/campaigns/join`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ code, ...(characterId ? { characterId } : {}) }),
  });
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string }) || {};
    throw new Error(err.message || "Failed to join campaign");
  }
  return (await res.json()) as { campaignId: string; campaign: Campaign; characterId?: string };
}

export async function fetchCampaignDetail(campaignId: string): Promise<CampaignDetail | null> {
  return read<CampaignDetail>(`/api/campaigns/${encodeURIComponent(campaignId)}`);
}

export async function fetchCharacterDetail(
  campaignId: string,
  characterId: string,
): Promise<CharacterDetailResponse | null> {
  return read<CharacterDetailResponse>(`/api/campaigns/${encodeURIComponent(campaignId)}/characters/${encodeURIComponent(characterId)}`);
}

export async function fetchCampaignPrompts(campaignId: string): Promise<PromptWithAnswers[]> {
  return (await read<{ prompts: PromptWithAnswers[] }>(`/api/campaigns/${encodeURIComponent(campaignId)}/prompts`))?.prompts ?? [];
}

/** Where the party is, if the DM has opened it to them. */
export async function fetchPlace(campaignId: string): Promise<PlaceForPlayer | null> {
  return (await read<{ place: PlaceForPlayer | null }>(`/api/campaigns/${encodeURIComponent(campaignId)}/place`))?.place ?? null;
}

/** The recorded answers to a question, as far as this player may hear them. The links expire: fetch when someone listens. */
export async function fetchAnswers(campaignId: string, promptUri: string): Promise<PromptAnswer[]> {
  return (await read<{ answers: PromptAnswer[] }>(`/api/campaigns/${encodeURIComponent(campaignId)}/answers?promptUri=${encodeURIComponent(promptUri)}`))?.answers ?? [];
}

/** Secrets told to the DM: every one for the DM, only your own for a player. The links expire, as above. */
export async function fetchSecrets(campaignId: string): Promise<PromptAnswer[]> {
  return (await read<{ secrets: PromptAnswer[] }>(`/api/campaigns/${encodeURIComponent(campaignId)}/secrets`))?.secrets ?? [];
}

/** Tell the DM something they didn't ask about. */
export async function tellSecretApi(campaignId: string, audio: Blob): Promise<void> {
  const form = new FormData();
  form.append("audio", audio, "secret.webm");
  const res = await fetch(`${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/secrets`, { method: "POST", credentials: "include", body: form });
  if (!res.ok) throw new Error("We couldn't send your secret. Try again.");
}

/** This player has started a chapter, so it isn't new to them on any device. */
export async function markHeardApi(campaignId: string, chapter: number): Promise<void> {
  await send("POST", `/api/campaigns/${encodeURIComponent(campaignId)}/heard`, { chapter });
}

/** The signed-in player's seal imprint, or null if they haven't pressed one. Throws if we couldn't find out. */
export async function fetchSealApi(): Promise<SealImprint | null> {
  const res = await read<{ imprint: SealImprint | null }>("/api/seal");
  if (!res) throw new Error("Couldn't load your seal.");
  return res.imprint;
}

export async function pressSealApi(imprint: SealImprint): Promise<void> {
  await send("POST", "/api/seal", { imprint });
}

/** The key a browser subscribes to alerts with (null if Bardcast isn't set up to send them), and whether this player runs Bardcast. */
export async function fetchAlertsSetup(): Promise<{ publicKey: string | null; operator: boolean }> {
  return (await read<{ publicKey: string | null; operator: boolean }>("/api/alerts")) ?? { publicKey: null, operator: false };
}

/** What has gone wrong lately. Only for whoever runs Bardcast. */
export async function fetchFailures(): Promise<Failure[]> {
  const body = await read<{ failures: Failure[] }>("/api/failures");
  if (!body) throw new Error("We couldn't load that. Try again.");
  return body.failures;
}

export async function clearFailureApi(kind: FailureKind): Promise<void> {
  await send("DELETE", `/api/failures/${kind}`);
}

/** Without `kinds`, the player's choices for this device stay as they were. Returns what they are now. */
export async function saveDeviceApi(subscription: PushSubscription, kinds?: AlertKind[]): Promise<AlertKind[]> {
  const { endpoint, keys } = subscription.toJSON();
  const res = await send("POST", "/api/alerts/devices", { endpoint, keys, ...(kinds ? { kinds } : {}) });
  return ((await res.json()) as { kinds: AlertKind[] }).kinds;
}

export async function forgetDeviceApi(endpoint: string): Promise<void> {
  await send("DELETE", "/api/alerts/devices", { endpoint });
}

export async function fetchPartyReadiness(
  campaignId: string,
  characterIds: string[],
): Promise<PartyReadiness | null> {
  const query = characterIds.map((c) => `character=${encodeURIComponent(c)}`).join("&");
  try {
    const res = await fetch(
      `${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(campaignId)}/readiness?${query}`,
      { credentials: "include" },
    );
    if (!res.ok) return null;
    return (await res.json()) as PartyReadiness;
  } catch {
    return null;
  }
}

export async function submitPromptReplyApi(
  params: {
    campaignId: string;
    characterId: string;
    promptUri: string;
    intent?: PromptIntent;
    audio: Blob;
    text?: string;
  },
  actingDid?: string,
): Promise<{ success: boolean; replyUri: string }> {
  const headers: Record<string, string> = {};
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  const form = new FormData();
  form.append("audio", params.audio, "reply.webm");
  form.append("promptUri", params.promptUri);
  form.append("intent", params.intent ?? "story");
  if (params.text?.trim()) form.append("text", params.text.trim());

  const res = await fetch(
    `${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(params.campaignId)}/characters/${encodeURIComponent(params.characterId)}/reply`,
    {
      method: "POST",
      headers,
      credentials: "include",
      body: form,
    },
  );
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string; error?: string }) || {};
    throw new Error(err.message || err.error || "We couldn't send your answer. Try again.");
  }
  return (await res.json()) as { success: boolean; replyUri: string };
}

export interface RpgActorLookupResponse {
  actor: RpgActorProfile | null;
  importDraft: RpgActorImportDraft | null;
}

export async function fetchMyRpgActor(actingDid?: string): Promise<RpgActorLookupResponse> {
  const headers: Record<string, string> = {};
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  try {
    const res = await fetch(`${ORCHESTRATOR}/api/rpg-actor/me`, {
      headers,
      credentials: "include",
    });
    if (!res.ok) return { actor: null, importDraft: null };
    return (await res.json()) as RpgActorLookupResponse;
  } catch {
    return { actor: null, importDraft: null };
  }
}

export async function importRpgActorApi(
  params: { displayName: string; class?: SrdClass },
  actingDid?: string,
): Promise<{ characterId: string; profile: CharacterProfile; notes: string[] }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  const res = await fetch(`${ORCHESTRATOR}/api/rpg-actor/import`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string }) || {};
    throw new Error(err.message || "Could not import your rpg.actor character.");
  }
  return (await res.json()) as { characterId: string; profile: CharacterProfile; notes: string[] };
}

export async function syncToRpgActorApi(
  characterId: string,
  actingDid?: string,
): Promise<{ characterId: string; synced: Array<{ uri: string; cid: string; system: string }> }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (actingDid) headers["X-Acting-Did"] = actingDid;
  const res = await fetch(`${ORCHESTRATOR}/api/rpg-actor/sync`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ characterId }),
  });
  if (!res.ok) {
    const err = ((await res.json().catch(() => ({}))) as { message?: string }) || {};
    throw new Error(err.message || "Could not sync to rpg.actor.");
  }
  return (await res.json()) as { characterId: string; synced: Array<{ uri: string; cid: string; system: string }> };
}
