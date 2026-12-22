import { ORCHESTRATOR, type Answer } from "@bardcast/app-kit";
import type { Campaign, Chapter, CharacterProfile, PromptWithAnswers } from "@bardcast/domain";

/** A campaign this player has a seat in, with everything they've been asked there. */
export interface Table {
  id: string;
  title: string;
  /** Who they answer as. */
  character: { id: string; name: string };
  prompts: PromptWithAnswers[];
  chapters: Chapter[];
}

async function read<T>(did: string, path: string): Promise<T> {
  const res = await fetch(`${ORCHESTRATOR}${path}`, { headers: { "X-Acting-Did": did }, credentials: "include" });
  if (!res.ok) throw new Error(`Couldn't load ${path} (${res.status}).`);
  return (await res.json()) as T;
}

/** The signed-in player's DID, or null when nobody is. Throws if we couldn't find out. */
export async function whoAmI(): Promise<string | null> {
  const res = await fetch(`${ORCHESTRATOR}/atproto/session`, { credentials: "include" });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`Couldn't check the sign-in (${res.status}).`);
  const data = (await res.json()) as { authenticated?: boolean; did?: string; user?: { did?: string } | null };
  return data.user?.did ?? (data.authenticated === false ? null : (data.did ?? null));
}

/** Every campaign they've brought a character to. `missed` when some of them didn't load. */
export async function loadTables(did: string): Promise<{ tables: Table[]; missed: boolean }> {
  const { campaigns } = await read<{ campaigns: { id: string; campaign: Campaign }[] }>(did, "/api/campaigns");
  const loaded = await Promise.allSettled(campaigns.map((c) => loadTable(did, c.id)));
  return {
    tables: loaded.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : [])),
    missed: loaded.some((r) => r.status === "rejected"),
  };
}

async function loadTable(did: string, id: string): Promise<Table | null> {
  const at = `/api/campaigns/${encodeURIComponent(id)}`;
  const [{ campaign, chapters, party }, { prompts }] = await Promise.all([
    read<{ campaign: Campaign; chapters: Chapter[]; party: { player: string; id: string; profile: CharacterProfile | null }[] }>(did, at),
    read<{ prompts: PromptWithAnswers[] }>(did, `${at}/prompts`),
  ]);
  const me = party.find((p) => p.player === did);
  if (!me?.profile) return null;
  return { id, title: campaign.title, character: { id: me.id, name: me.profile.displayName }, prompts, chapters };
}

export async function sendAnswer(did: string, table: Table, prompt: PromptWithAnswers, { audio, text }: Answer): Promise<void> {
  if (!audio) return;
  const form = new FormData();
  form.append("audio", audio, "reply.webm");
  form.append("promptUri", prompt.antiphonyPromptUri ?? "");
  form.append("intent", prompt.intent);
  if (text) form.append("text", text);
  const res = await fetch(`${ORCHESTRATOR}/api/campaigns/${encodeURIComponent(table.id)}/characters/${encodeURIComponent(table.character.id)}/reply`, {
    method: "POST",
    headers: { "X-Acting-Did": did },
    body: form,
    credentials: "include",
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(err.message || "We couldn't send that. Your recording is still here, so try again.");
  }
}
