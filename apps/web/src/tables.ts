import { isAnswered, type CampaignSummary, type Chapter, type ChatSummary, type DeletedCampaignSummary, type PartyReadiness, type PromptAnswers, type PromptWithAnswers } from "@bardcast/domain";
import { useCallback, useEffect, useState } from "react";
import {
  fetchCampaignDetail,
  fetchCampaignPrompts,
  fetchChats,
  fetchPartyReadiness,
  fetchUserCampaigns,
} from "./api.js";
import { memberShortName } from "./names.js";

export interface Table extends CampaignSummary {
  /** Whether the signed-in player runs this table. */
  isDm: boolean;
  /** Newest first. */
  prompts: PromptWithAnswers[];
  chapters: Chapter[];
  /** The last chapter (by index) the signed-in player has played; 0 for none. */
  heardThrough: number;
  /** They're playing in it, and haven't said anything yet. */
  newHere: boolean;
  /** Null when the orchestrator couldn't say. */
  readiness: PartyReadiness | null;
  /** The signed-in player's character at this table, if they've brought one. */
  myCharacterId: string | null;
  /** What to call each character in the party, by id. */
  names: Record<string, string>;
  /** Its prompts and chapters didn't load, so don't read anything into them being empty. */
  partial: boolean;
}

/**
 * The signed-in player's tables with their prompts, loaded once for the shell
 * so every page reads the same list. `failed` means the list itself didn't
 * load; a single table that didn't is marked `partial`. In a demo session there
 * is no orchestrator to ask, so nothing loading is expected. Once they've
 * loaded, a reload keeps them up until the new ones are in.
 */
export function useTables(did: string, simulated: boolean): { tables: Table[]; /** The groups they're in. */ chats: ChatSummary[]; /** Deleted ones they ran or played in, until they're gone for good. */ deleted: DeletedCampaignSummary[]; /** Undefined until we know. */ mayHost: boolean | undefined; loading: boolean; failed: boolean; reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const key = `${did}#${attempt}`;
  const [loaded, setLoaded] = useState<{ did: string; key: string; tables: Table[]; chats?: ChatSummary[]; deleted?: DeletedCampaignSummary[]; mayHost?: boolean; failed: boolean }>({ did: "", key: "", tables: [], failed: false });
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [{ campaigns, deleted, mayHost }, chats] = await Promise.all([fetchUserCampaigns(did), fetchChats(did)]);
      return { mayHost, chats, deleted, tables: await Promise.all(campaigns.map((t) => loadTable(t, did))) };
    })().then(
      (found) => {
        if (!cancelled) setLoaded({ did, key, ...found, failed: false });
      },
      () => {
        // Looking again and failing takes nothing away from what they can already see.
        if (!cancelled) setLoaded((prev) => (prev.did === did && !prev.failed ? { ...prev, key } : { did, key, tables: [], failed: !simulated }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [did, key, simulated]);

  return { tables: loaded.tables, chats: loaded.chats ?? [], deleted: loaded.deleted ?? [], mayHost: loaded.mayHost, loading: loaded.did !== did || (loaded.failed && loaded.key !== key), failed: loaded.failed, reload };
}

async function loadTable(t: CampaignSummary, did: string): Promise<Table> {
  const isDm = t.campaign.dm === did;
  try {
    const [prompts, detail] = await Promise.all([fetchCampaignPrompts(t.id), fetchCampaignDetail(t.id)]);
    // The party's characters, as seated: a player who brought one is keyed by it, not their DID.
    const characterIds = detail?.party.map((p) => p.id) ?? t.campaign.party.map((uri) => uri.replace(/^at:\/\//, ""));
    const readiness = characterIds.length > 0 ? await fetchPartyReadiness(t.id, characterIds) : null;
    const names = Object.fromEntries((detail?.party ?? []).map((p) => [p.id, memberShortName(p)]));
    const mine = detail?.party.find((p) => p.player === did);
    prompts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const myCharacterId = mine && mine.id !== did ? mine.id : null;
    return { ...t, isDm, newHere: isNewHere(detail?.spoken, prompts, myCharacterId), prompts, chapters: detail?.chapters ?? [], heardThrough: detail?.heardThrough ?? 0, readiness, myCharacterId, names, partial: false };
  } catch {
    return { ...t, isDm, newHere: false, prompts: [], chapters: [], heardThrough: 0, readiness: null, myCharacterId: null, names: {}, partial: true };
  }
}

/** Somebody has brought a character, and not said a word or answered anything. An older server doesn't say, and then they aren't. */
export const isNewHere = (spoken: boolean | undefined, prompts: PromptWithAnswers[], characterId: string | null, sent: ReadonlySet<string> = new Set()): boolean =>
  spoken === false && characterId !== null && !prompts.some((p) => isAnswered(p, characterId, sent));

/** The ones that haven't ended. */
export const goingOn = (tables: Table[]): Table[] => tables.filter((t) => !t.campaign.endedAt);

/**
 * Where a table is in its story, in one line: chapters told, and how close the
 * next one is (characters whose replies have cleared the readiness gate).
 */
export function whereYouAre(t: Table): string {
  if (t.partial) return "Couldn't load the latest";
  const told = t.chapters.filter((c) => c.status === "ready").length;
  if (t.campaign.endedAt) return told > 0 ? `Ended · ${told} told` : "Ended";
  const inFlight = t.chapters.some((c) => c.status === "writing" || c.status === "rendering");
  const next = told + 1;
  if (t.campaign.party.length === 0) return t.isDm ? "Invite your players to join" : "Waiting for players to join";
  if (inFlight) return `Ch. ${next} is being made now`;
  if (t.prompts.length === 0) {
    const waiting = t.isDm ? "your players are waiting for a question" : "waiting for the DM's question";
    return told === 0 ? waiting[0]!.toUpperCase() + waiting.slice(1) : `${told} told · ${waiting}`;
  }
  const total = t.campaign.party.length;
  const ready = t.readiness ? total - t.readiness.blocking.length : null;
  const gathering = ready === null ? "collecting answers" : t.readiness?.ready ? "everyone's ready" : `${ready} of ${total} ready`;
  return `${told > 0 ? `${told} told · ` : ""}Ch. ${next}: ${gathering}`;
}

/** Told chapters this player hasn't played, in story order. A DM made them, so none are news to one. */
export function newEpisodes(t: Table, heard: ReadonlyMap<string, number>): Chapter[] {
  if (t.isDm) return [];
  const through = Math.max(t.heardThrough, heard.get(t.id) ?? 0);
  return t.chapters.filter((c) => c.status === "ready" && c.index > through).sort((a, b) => a.index - b.index);
}

/** "Waiting on Bram and Oskar." */
export function waitingOn({ waiting }: PromptAnswers, nameOf: (id: string) => string): string {
  const names = waiting.map(nameOf);
  return `Waiting on ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}.`;
}

/** "2 of 3 answered so far. Waiting on Oskar." */
export function answerCount(answers: PromptAnswers, nameOf: (id: string) => string): string {
  const { answered, waiting } = answers;
  const total = answered.length + waiting.length;
  if (total === 0) return "";
  if (waiting.length === 0) return total === 1 ? `${nameOf(answered[0]!)} has answered.` : "Everyone's answered.";
  const soFar = total === 1 ? "" : answered.length === 0 ? "No answers yet. " : `${answered.length} of ${total} answered so far. `;
  return soFar + waitingOn(answers, nameOf);
}
