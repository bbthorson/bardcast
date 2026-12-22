import type { Chapter, PartyReadiness, Prompt } from "@bardcast/domain";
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
  prompts: Prompt[];
  chapters: Chapter[];
  /** Null when the orchestrator couldn't say. */
  readiness: PartyReadiness | null;
  /** The signed-in player's character at this table, if they've brought one. */
  myCharacterId: string | null;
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
    const mine = detail?.party.find((p) => p.player === did);
    prompts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { ...t, isDm, prompts, chapters: detail?.chapters ?? [], readiness, myCharacterId: mine && mine.id !== did ? mine.id : null, partial: false };
  } catch {
    return { ...t, isDm, prompts: [], chapters: [], readiness: null, myCharacterId: null, partial: true };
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

/** Whether a prompt asks the player: everyone, or them by DID or by the character they brought. */
export function promptIsFor(prompt: Prompt, did: string, characterId?: string | null): boolean {
  return (
    prompt.audience.length === 0 ||
    prompt.audience.some((uri) => uri.includes(did) || (characterId ? uri === `at://${characterId}` : false))
  );
}
