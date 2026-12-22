import type { Chapter, PartyReadiness, Prompt, PromptAnswers, PromptWithAnswers } from "@bardcast/domain";
import { useCallback, useEffect, useState } from "react";
import {
  fetchCampaignDetail,
  fetchCampaignPrompts,
  fetchPartyReadiness,
  fetchUserCampaigns,
  type CampaignSummary,
} from "./api.js";

export interface Table extends CampaignSummary {
  /** Whether the signed-in player runs this table. */
  isDm: boolean;
  /** Newest first. */
  prompts: PromptWithAnswers[];
  chapters: Chapter[];
  /** The last chapter (by index) the signed-in player has played; 0 for none. */
  heardThrough: number;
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
 * so all three tabs read the same list. `failed` means the list itself didn't
 * load; a single table that didn't is marked `partial`. In a demo session there
 * is no orchestrator to ask, so nothing loading is expected.
 */
export function useTables(did: string, simulated: boolean): { tables: Table[]; loading: boolean; failed: boolean; reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const key = `${did}#${attempt}`;
  const [loaded, setLoaded] = useState<{ key: string; tables: Table[]; failed: boolean }>({ key: "", tables: [], failed: false });
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = await fetchUserCampaigns(did);
      return Promise.all(list.map((t) => loadTable(t, did)));
    })().then(
      (tables) => {
        if (!cancelled) setLoaded({ key, tables, failed: false });
      },
      () => {
        if (!cancelled) setLoaded({ key, tables: [], failed: !simulated });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [did, key, simulated]);

  return { tables: loaded.tables, loading: loaded.key !== key, failed: loaded.failed, reload };
}

async function loadTable(t: CampaignSummary, did: string): Promise<Table> {
  const isDm = t.campaign.dm === did;
  try {
    const [prompts, detail] = await Promise.all([fetchCampaignPrompts(t.id), fetchCampaignDetail(t.id)]);
    // The party's characters, as seated: a player who brought one is keyed by it, not their DID.
    const characterIds = detail?.party.map((p) => p.id) ?? t.campaign.party.map((uri) => uri.replace(/^at:\/\//, ""));
    const readiness = characterIds.length > 0 ? await fetchPartyReadiness(t.id, characterIds) : null;
    const names = Object.fromEntries((detail?.party ?? []).map((p) => [p.id, p.profile?.displayName?.split(" ")[0] ?? "a new player"]));
    const mine = detail?.party.find((p) => p.player === did);
    prompts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { ...t, isDm, prompts, chapters: detail?.chapters ?? [], heardThrough: detail?.heardThrough ?? 0, readiness, myCharacterId: mine && mine.id !== did ? mine.id : null, names, partial: false };
  } catch {
    return { ...t, isDm, prompts: [], chapters: [], heardThrough: 0, readiness: null, myCharacterId: null, names: {}, partial: true };
  }
}

/**
 * Where a table is in its story, in one line: chapters told, and how close the
 * next one is (characters whose replies have cleared the readiness gate).
 */
export function whereYouAre(t: Table): string {
  if (t.partial) return "Couldn't load the latest";
  const told = t.chapters.filter((c) => c.status === "ready").length;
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

/** Whether a prompt asks the player: everyone, or them by DID or by the character they brought. */
export function promptIsFor(prompt: Prompt, did: string, characterId?: string | null): boolean {
  return (
    prompt.audience.length === 0 ||
    prompt.audience.some((uri) => uri.includes(did) || (characterId ? uri === `at://${characterId}` : false))
  );
}

/** Who has answered, counting what this player sent since the page loaded. Undefined when we don't know. */
export function answersOf(prompt: PromptWithAnswers, me: string | null, sent: ReadonlySet<string>): PromptAnswers | undefined {
  const { answers, antiphonyPromptUri } = prompt;
  if (!answers || !me || !antiphonyPromptUri || !sent.has(antiphonyPromptUri) || !answers.waiting.includes(me)) return answers;
  return { answered: [...answers.answered, me], waiting: answers.waiting.filter((id) => id !== me) };
}

/** Whether this character has answered, as far as we know. */
export function isAnswered(prompt: PromptWithAnswers, me: string, sent: ReadonlySet<string>): boolean {
  return Boolean((prompt.antiphonyPromptUri && sent.has(prompt.antiphonyPromptUri)) || prompt.answers?.answered.includes(me));
}

/** A chapter has been told since this was asked, so nobody is waiting on it any more. */
export function toldSince(prompt: Prompt, chapters: readonly Chapter[]): boolean {
  return chapters.some((c) => c.status === "ready" && c.createdAt > prompt.createdAt);
}

/**
 * A player's side of the questions: what still needs their answer, newest
 * first, and the last one they answered if its chapter is still to come.
 *
 * The newest question counts as unanswered when we can't tell, so a failed
 * lookup never hides it. Older ones only count while no chapter has been told since.
 */
export function myQuestions(
  { prompts, chapters }: { prompts: PromptWithAnswers[]; chapters: readonly Chapter[] },
  did: string,
  characterId: string | null,
  sent: ReadonlySet<string>,
): { ask: PromptWithAnswers[]; answered: PromptWithAnswers | null } {
  const me = characterId ?? did;
  const mine = prompts.filter((p) => promptIsFor(p, did, characterId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const done = (p: PromptWithAnswers) => isAnswered(p, me, sent);
  return {
    ask: mine.filter((p, i) => !done(p) && (i === 0 || (p.answers !== undefined && !toldSince(p, chapters)))),
    answered: mine.find((p) => done(p) && !toldSince(p, chapters)) ?? null,
  };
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
