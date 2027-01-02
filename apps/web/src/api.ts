import {
  AlertsSetup,
  AnswersResponse,
  CampaignDetail,
  CampaignsResponse,
  CampaignSummary,
  DeletedCampaignDetail,
  DeletingPreview,
  type DeletedCampaignSummary,
  CharacterDetail,
  ChatPage,
  ChatsResponse,
  type ChatSummary,
  DeviceResponse,
  FailuresResponse,
  Host,
  HostsResponse,
  AtTheFire,
  InvitePreview,
  InviteResponse,
  JoinResponse,
  StartedGroupResponse,
  LeavingPreview,
  AccountCopyResponse,
  OwnCharactersResponse,
  PartyReadiness,
  PlayerPlaceResponse,
  PromptsResponse,
  RpgActorImportResponse,
  RpgActorLookup,
  RpgActorSyncResponse,
  SealResponse,
  SecretsResponse,
  SentResponse,
  type AlertKind,
  type Failure,
  type FailureKind,
  type AccountCopy,
  type OwnCharacter,
  type PlaceForPlayer,
  type PromptAnswer,
  type PromptWithAnswers,
  type SealImprint,
  type LessonId,
  LessonsResponse,
  type SrdClass,
} from "@bardcast/domain";
import { campaignPath, fileUrl, find, request, send } from "./request.js";

export async function fetchUserCampaigns(did?: string): Promise<{ campaigns: CampaignSummary[]; deleted: DeletedCampaignSummary[]; mayHost: boolean }> {
  const found = await find("/api/campaigns", CampaignsResponse, { did });
  return { campaigns: found?.campaigns ?? [], deleted: found?.deleted ?? [], mayHost: found?.mayHost ?? true };
}

/** The groups they're in, and every campaign in each. */
export async function fetchChats(did?: string): Promise<ChatSummary[]> {
  return (await request("/api/chats", ChatsResponse, { did })).chats;
}

const chatPath = (chatId: string, rest = "") => `/api/chats/${encodeURIComponent(chatId)}${rest}`;
const memberPath = (chatId: string, did: string, rest = "") => chatPath(chatId, `/members/${encodeURIComponent(did)}${rest}`);

/** Start a group of their own. They're on its road as this character. */
export function startGroupApi(name: string, characterId: string): Promise<Joined> {
  return request("/api/chats", StartedGroupResponse, { method: "POST", json: { name, characterId }, failed: "We couldn't start that. Try again." });
}

export function renameChatApi(chatId: string, name: string): Promise<void> {
  return send(chatPath(chatId), { method: "PUT", json: { name }, failed: "We couldn't rename it. Try again." });
}

/** Delete a group with no campaigns left in it. */
export function deleteChatApi(chatId: string): Promise<void> {
  return send(chatPath(chatId), { method: "DELETE", failed: "We couldn't delete it. Try again." });
}

export async function createChatInviteApi(chatId: string): Promise<string> {
  return (await request(chatPath(chatId, "/invites"), InviteResponse, { method: "POST", failed: "We couldn't make an invite. Try again." })).code;
}

export function setAdminApi(chatId: string, did: string, admin: boolean): Promise<void> {
  return send(memberPath(chatId, did), { method: "PUT", json: { admin }, failed: "That didn't work. Try again." });
}

/** Who may host, for whoever runs Bardcast. */
export async function fetchHosts(): Promise<Host[]> {
  return (await request("/api/hosts", HostsResponse, { failed: "We couldn't load the list. Try again." })).hosts;
}

export function addHostApi(handle: string): Promise<Host> {
  return request("/api/hosts", Host, { method: "POST", json: { handle }, failed: "We couldn't add them. Try again." });
}

export function removeHostApi(did: string): Promise<void> {
  return send(`/api/hosts/${encodeURIComponent(did)}`, { method: "DELETE" });
}

export function createCampaignApi(params: { title: string; premise?: string; calendar?: string; chatId?: string }, did?: string): Promise<CampaignSummary> {
  return request("/api/campaigns", CampaignSummary, { method: "POST", json: params, did, failed: "We couldn't start your campaign. Try again." });
}

export async function createInviteApi(campaignId: string, did?: string): Promise<string> {
  return (await request(campaignPath(campaignId, "/invites"), InviteResponse, { method: "POST", did, failed: "We couldn't make an invite. Try again." })).code;
}

/** What an invite shows before signing in. Null when it doesn't work. */
export function fetchFire(code: string): Promise<AtTheFire | null> {
  return find(`/api/invites/${encodeURIComponent(code)}/fire`, AtTheFire, { failed: "We couldn't check that invite. Try again in a moment." });
}

/** Whether your character may be seen by whoever opens one. */
export function sitAtTheFireApi(chatId: string, there: boolean): Promise<void> {
  return send(chatPath(chatId, "/fire"), { method: "PUT", json: { there }, failed: "That didn't save. Try again." });
}

/** Where to play a line left at the fire, for as long as the invite works. */
export const lineUrl = (code: string, id: string) => fileUrl(`/api/invites/${encodeURIComponent(code)}/fire/${encodeURIComponent(id)}`);
/** Your own. `take` is only so a new one isn't the last one again. */
export const myLineUrl = (chatId: string, take: number) => fileUrl(`${chatPath(chatId, "/fire/line")}?take=${take}`);

export async function leaveLineApi(chatId: string, audio: Blob): Promise<void> {
  const form = new FormData();
  form.append("audio", audio, "line.webm");
  await send(chatPath(chatId, "/fire/line"), { method: "POST", form, failed: "We couldn't save that. Try again." });
}

export function takeLineDownApi(chatId: string): Promise<void> {
  return send(chatPath(chatId, "/fire/line"), { method: "DELETE", failed: "We couldn't delete it. Try again." });
}

/** Where an invite leads, before joining. Null when the code isn't one. */
export function fetchInvite(code: string, did?: string): Promise<InvitePreview | null> {
  return find(`/api/invites/${encodeURIComponent(code)}`, InvitePreview, { did, failed: "We couldn't check that invite. Try again in a moment." });
}

/** The signed-in player's characters that can take a seat. */
export async function fetchMyCharacters(did?: string): Promise<OwnCharacter[]> {
  return (await request("/api/characters", OwnCharactersResponse, { did, failed: "We couldn't load your characters. Try again in a moment." })).characters;
}

/** What they're in now: a group, and a campaign in it if there was one to join. */
export interface Joined {
  chatId: string;
  campaignId?: string | undefined;
}

/** Join a campaign from the group it's in. */
export function joinFromGroupApi(campaignId: string, characterId: string): Promise<Joined> {
  return request(campaignPath(campaignId, "/join"), JoinResponse, { method: "POST", json: { characterId }, failed: "We couldn't add you to that campaign. Try again." });
}

/** End a campaign, or open it again, as its DM. */
export function setEndedApi(campaignId: string, ended: boolean): Promise<void> {
  return send(campaignPath(campaignId, "/ended"), { method: "PUT", json: { ended } });
}

/** Let somebody you took out join again. */
export function letBackInApi(campaignId: string, did: string): Promise<void> {
  return send(campaignPath(campaignId, `/removed/${encodeURIComponent(did)}`), { method: "DELETE" });
}

export async function joinCampaignApi(code: string, did?: string, characterId?: string): Promise<Joined> {
  return request("/api/campaigns/join", JoinResponse, {
    method: "POST",
    json: { code, ...(characterId ? { characterId } : {}) },
    did,
    failed: "We couldn't add you to that campaign. Try again.",
  });
}

/** Delete a campaign, as its DM. It can be brought back for a while. */
export function deleteCampaignApi(campaignId: string): Promise<void> {
  return send(campaignPath(campaignId), { method: "DELETE", failed: "We couldn't delete that campaign, so nothing's changed. Try again." });
}

/** What goes with a campaign, before its DM deletes it. */
export function fetchDeletingApi(campaignId: string): Promise<DeletingPreview> {
  return request(campaignPath(campaignId, "/deleting"), DeletingPreview);
}

/** What you can still save from a deleted campaign, or have deleted. */
export function fetchDeletedApi(campaignId: string): Promise<DeletedCampaignDetail> {
  return request(campaignPath(campaignId, "/deleted"), DeletedCampaignDetail, { failed: "We couldn't load that. Try again." });
}

/** Where a deleted campaign's chapter downloads from. */
export const savedChapterUrl = (campaignId: string, chapterId: string) => fileUrl(campaignPath(campaignId, `/deleted/chapters/${encodeURIComponent(chapterId)}/audio`));

/** Delete what you saved in your own account during a deleted campaign. */
export function deleteMineApi(campaignId: string): Promise<void> {
  return send(campaignPath(campaignId, "/deleted/mine"), { method: "DELETE", failed: "We couldn't delete all of them. Try again." });
}

/** Bring back one you deleted. */
export function restoreCampaignApi(campaignId: string, did?: string): Promise<void> {
  return send(campaignPath(campaignId, "/restore"), { method: "POST", did, failed: "We couldn't bring that campaign back. Try again." });
}

/** A campaign, or a whole group. */
export type Leaving = { campaignId: string } | { chatId: string };
const leavingPath = (from: Leaving, did: string, what: "leaving" | "leave") =>
  "chatId" in from ? memberPath(from.chatId, did, `/${what}`) : campaignPath(from.campaignId, `/players/${encodeURIComponent(did)}/${what}`);

/** What somebody has recorded there, before they leave it. */
export function fetchLeavingApi(from: Leaving, did: string): Promise<LeavingPreview> {
  return request(leavingPath(from, did, "leaving"), LeavingPreview);
}

/** Leave, or as its DM or admin take somebody out of it. */
export function leaveApi(from: Leaving, did: string, options: { deleteRecordings: boolean }): Promise<void> {
  return send(leavingPath(from, did, "leave"), { method: "POST", json: options, failed: "That didn't work, so nothing's changed. Try again." });
}

export function fetchCampaignDetail(campaignId: string): Promise<CampaignDetail | null> {
  return find(campaignPath(campaignId), CampaignDetail);
}

export function fetchCharacterDetail(campaignId: string, characterId: string): Promise<CharacterDetail | null> {
  return find(campaignPath(campaignId, `/characters/${encodeURIComponent(characterId)}`), CharacterDetail);
}

export async function fetchCampaignPrompts(campaignId: string): Promise<PromptWithAnswers[]> {
  return (await find(campaignPath(campaignId, "/prompts"), PromptsResponse))?.prompts ?? [];
}

/** Where the party is, if the DM has opened it to them. */
export async function fetchPlace(campaignId: string): Promise<PlaceForPlayer | null> {
  return (await find(campaignPath(campaignId, "/place"), PlayerPlaceResponse))?.place ?? null;
}

/** The recorded answers to a question, as far as this player may hear them. The links expire: fetch when someone listens. */
export async function fetchAnswers(campaignId: string, promptUri: string): Promise<PromptAnswer[]> {
  return (await find(campaignPath(campaignId, `/answers?promptUri=${encodeURIComponent(promptUri)}`), AnswersResponse))?.answers ?? [];
}

/** The campaign as a chat: its newest page, or the one before `before`. The links in it expire, as above. */
export function fetchChat(campaignId: string, before?: string): Promise<ChatPage> {
  return request(campaignPath(campaignId, `/chat?stream=1&arrivals=1${before ? `&before=${encodeURIComponent(before)}` : ""}`), ChatPage, { failed: "We couldn't load that. Try again." });
}

/** Say something under a post: as yourself, or on the path as your character. */
export async function talkApi(campaignId: string, params: { under: string; to?: string | undefined; inCharacter: boolean; audio: Blob }): Promise<void> {
  const form = new FormData();
  form.append("audio", params.audio, "talk.webm");
  form.append("under", params.under);
  if (params.to) form.append("to", params.to);
  if (params.inCharacter) form.append("as", "character");
  await send(campaignPath(campaignId, "/chat/replies"), { method: "POST", form, failed: "We couldn't send that. Try again." });
}

/** Say something on the path, to everyone or to one player's character. */
export async function sayOnPathApi(campaignId: string, params: { asks?: string | undefined; audio: Blob }): Promise<void> {
  const form = new FormData();
  form.append("audio", params.audio, "path.webm");
  if (params.asks) form.append("asks", params.asks);
  await send(campaignPath(campaignId, "/chat/path"), { method: "POST", form, failed: "We couldn't send that. Try again." });
}

/** "That was me": it goes to the table, with its replies, and doesn't count. */
export function moveToTableApi(campaignId: string, uri: string): Promise<void> {
  return send(campaignPath(campaignId, "/chat/path/move"), { method: "POST", json: { uri }, failed: "We couldn't move that. Try again." });
}

/** Secrets told to the DM: every one for the DM, only your own for a player. The links expire, as above. */
export async function fetchSecrets(campaignId: string): Promise<PromptAnswer[]> {
  return (await find(campaignPath(campaignId, "/secrets"), SecretsResponse))?.secrets ?? [];
}

/** Tell the DM something they didn't ask about. */
export async function tellSecretApi(campaignId: string, audio: Blob): Promise<void> {
  const form = new FormData();
  form.append("audio", audio, "secret.webm");
  await send(campaignPath(campaignId, "/secrets"), { method: "POST", form, failed: "We couldn't send your secret. Try again." });
}

/** This player has started a chapter, so it isn't new to them on any device. */
export function markHeardApi(campaignId: string, chapter: number): Promise<void> {
  return send(campaignPath(campaignId, "/heard"), { method: "POST", json: { chapter } });
}

/** The signed-in player's seal imprint, or null if they haven't pressed one. Throws if we couldn't find out. */
export async function fetchSealApi(): Promise<SealImprint | null> {
  return (await request("/api/seal", SealResponse)).imprint;
}

export function pressSealApi(imprint: SealImprint): Promise<void> {
  return send("/api/seal", { method: "POST", json: { imprint } });
}

/** What they've been shown about the chat (packages/domain/src/lessons.ts). */
export async function fetchLessons(): Promise<string[]> {
  return (await request("/api/lessons", LessonsResponse)).learned;
}

export function learnLessonApi(lesson: LessonId): Promise<void> {
  return send(`/api/lessons/${lesson}`, { method: "PUT" });
}

/** The key a browser subscribes to alerts with, and whether this player runs Bardcast. */
export function fetchAlertsSetup(): Promise<AlertsSetup> {
  return request("/api/alerts", AlertsSetup);
}

/** What has gone wrong lately. Only for whoever runs Bardcast. */
export async function fetchFailures(): Promise<Failure[]> {
  return (await request("/api/failures", FailuresResponse, { failed: "We couldn't load that. Try again." })).failures;
}

export function clearFailureApi(kind: FailureKind): Promise<void> {
  return send(`/api/failures/${kind}`, { method: "DELETE" });
}

/** Without `kinds`, the player's choices for this device stay as they were. Returns what they are now. */
export async function saveDeviceApi(subscription: PushSubscription, kinds?: AlertKind[]): Promise<AlertKind[]> {
  const { endpoint, keys } = subscription.toJSON();
  return (await request("/api/alerts/devices", DeviceResponse, { method: "POST", json: { endpoint, keys, ...(kinds ? { kinds } : {}) } })).kinds;
}

export function forgetDeviceApi(endpoint: string): Promise<void> {
  return send("/api/alerts/devices", { method: "DELETE", json: { endpoint } });
}

/** Null if we couldn't find out: the screens that show it do without. */
export function fetchPartyReadiness(campaignId: string, characterIds: string[]): Promise<PartyReadiness | null> {
  const query = characterIds.map((c) => `character=${encodeURIComponent(c)}`).join("&");
  return request(campaignPath(campaignId, `/readiness?${query}`), PartyReadiness).catch(() => null);
}

export async function submitPromptReplyApi(
  params: { campaignId: string; characterId: string; promptUri: string; audio: Blob; text?: string },
  did?: string,
): Promise<void> {
  const form = new FormData();
  form.append("audio", params.audio, "reply.webm");
  form.append("promptUri", params.promptUri);
  if (params.text?.trim()) form.append("text", params.text.trim());
  await request(campaignPath(params.campaignId, `/characters/${encodeURIComponent(params.characterId)}/reply`), SentResponse, {
    method: "POST",
    form,
    did,
    failed: "We couldn't send your answer. Try again.",
  });
}

/** They've agreed to this character being public in their own account. */
export async function putInAccount(characterId: string, did?: string): Promise<AccountCopy> {
  const { account } = await request(`/api/characters/${encodeURIComponent(characterId)}/account`, AccountCopyResponse, {
    method: "POST",
    did,
    failed: "We couldn't save that character to your account. Try again.",
  });
  return account;
}

/** Nothing there, if we couldn't find out: rpg.actor is an extra. */
export function fetchMyRpgActor(did?: string): Promise<RpgActorLookup> {
  return request("/api/rpg-actor/me", RpgActorLookup, { did }).catch(() => ({ actor: null, importDraft: null }));
}

export async function importRpgActorApi(params: { displayName: string; class?: SrdClass }, did?: string): Promise<void> {
  await request("/api/rpg-actor/import", RpgActorImportResponse, {
    method: "POST",
    // You.tsx says so beside the button.
    json: { ...params, toAccount: true },
    did,
    failed: "We couldn't bring in your rpg.actor character. Try again.",
  });
}

export async function syncToRpgActorApi(characterId: string, did?: string): Promise<void> {
  await request("/api/rpg-actor/sync", RpgActorSyncResponse, {
    method: "POST",
    json: { characterId },
    did,
    failed: "We couldn't send that character to rpg.actor. Try again.",
  });
}
