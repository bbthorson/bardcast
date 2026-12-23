import { Button, Page, Sheet } from "@bardcast/app-kit";
import { voice as lines, voiceHues } from "@bardcast/brand";
import { answersOf, myQuestions, type Player, type RpgActorSpriteView, type VoiceProfile } from "@bardcast/domain";
import { useMemo } from "react";
import { newEpisodes, waitingOn, type Table } from "../tables.js";
import type { Alerts } from "../alerts.js";
import { AlertsControl } from "../components/AlertsControl.js";
import { HomeRoom } from "../components/place/HomeRoom.js";
import type { SceneCharacter } from "../components/place/PlaceScene.js";
import { useMyCharacters, type MyCharacters } from "../characters.js";
import { useMayHost } from "../hosting.js";
import { path } from "../routes.js";
import { LoadFailed, styles } from "../ui.js";
import { lookOf } from "./CreationWalk.js";

/** What a character wears before a campaign gives them a place in its party. */
const OWN_HUE = 35;

export interface UpNextAction {
  key: string;
  /** The campaign it's in, if it's in one. */
  campaignId?: string;
  /** Small mono line above the title: where this comes from. */
  context: string;
  title: string;
  body?: string;
  cta: string;
  href: string;
}

/**
 * What needs you now, derived from your tables and your voice seal. Order is
 * priority: episodes you haven't heard (the next question may follow from one),
 * then the DM's open questions to you, then tables waiting on you
 * as DM, then your voice seal.
 */
export function upNextActions(
  player: Player,
  tables: Table[],
  /** Questions answered since the page loaded, by their Antiphony uri. */
  sent: ReadonlySet<string>,
  /** Chapters played since the page loaded, by campaign. */
  heard: ReadonlyMap<string, number>,
  /** "unknown" while it loads, or if it didn't: don't tell someone to set up a voice they may have. */
  voice: VoiceProfile | null | "unknown",
): UpNextAction[] {
  const actions: UpNextAction[] = [];

  for (const t of tables) {
    const [episode, ...later] = newEpisodes(t, heard);
    if (!episode) continue;
    actions.push({
      key: `episode:${t.id}`,
      campaignId: t.id,
      context: `${t.campaign.title} · new episode`,
      title: episode.title,
      ...(later.length > 0 ? { body: `Then ${later.length} more to catch up on.` } : {}),
      cta: episode.audioRef ? "Listen" : "Read it",
      href: path.campaign(t.id, episode.index),
    });
  }

  for (const t of tables) {
    if (t.isDm) continue;
    const { ask } = myQuestions(t, player.did, t.myCharacterId, sent);
    const prompt = ask[0];
    if (prompt) {
      actions.push({
        key: `answer:${t.id}`,
        campaignId: t.id,
        context: `${t.campaign.title} · your DM asks${ask.length > 1 ? ` · 1 of ${ask.length}` : ""}`,
        title: prompt.title,
        ...(prompt.scene ? { body: prompt.scene } : {}),
        cta: "Answer out loud",
        href: path.campaign(t.id),
      });
    }
  }

  for (const t of tables) {
    if (!t.isDm || t.partial) continue;
    if (t.campaign.party.length === 0) {
      actions.push({
        key: `invite:${t.id}`,
        campaignId: t.id,
        context: `${t.campaign.title} · you're the DM`,
        title: "Invite your players",
        body: "No one has joined yet. You can make an invite link in the DM console.",
        cta: "Open the campaign",
        href: path.campaign(t.id),
      });
    } else if (t.prompts.length === 0) {
      actions.push({
        key: `first-prompt:${t.id}`,
        campaignId: t.id,
        context: `${t.campaign.title} · you're the DM`,
        title: "Ask the party their first question",
        body: `${t.campaign.party.length} ${t.campaign.party.length === 1 ? "player is" : "players are"} ready when you are.`,
        cta: "Open the campaign",
        href: path.campaign(t.id),
      });
    }
  }

  if (voice !== "unknown" && (!voice || voice.status === "unlinked")) {
    actions.push({
      key: "voice",
      context: "your voice",
      title: "Set up your voice",
      body: "Chapters are told in the party's own voices. Yours isn't ready yet.",
      cta: "Set up my voice",
      href: path.voice,
    });
  }

  return actions;
}

/** Campaigns where you've done your part and the chapter is still to come: who it's waiting on now. */
export function answeredNotes(player: Player, tables: Table[], sent: ReadonlySet<string>): AnsweredNote[] {
  return tables.flatMap((t) => {
    if (t.isDm || t.partial) return [];
    const { ask, answered } = myQuestions(t, player.did, t.myCharacterId, sent);
    if (ask.length > 0 || !answered) return [];
    const answers = answersOf(answered, t.myCharacterId ?? player.did, sent);
    const others = answers && answers.waiting.length > 0 ? waitingOn(answers, (id) => t.names[id] ?? "a new player") : "Your DM takes it from here.";
    return [{ id: t.id, title: t.campaign.title, note: `You've answered. ${others}` }];
  });
}

export interface AnsweredNote {
  id: string;
  title: string;
  note: string;
}

/** Who's in the room: your party with you in it, or whoever you'd play, and your other characters at the bar. */
export function whoIsIn(table: Pick<Table, "names" | "myCharacterId"> | undefined, mine: Pick<MyCharacters, "made" | "imported">, sprite?: RpgActorSpriteView): { party: SceneCharacter[]; atBar: SceneCharacter[]; unfinished: string | null } {
  // Looking as they do on the campaign's page, which goes by place in the party.
  const party: SceneCharacter[] = Object.entries(table?.names ?? {}).map(([id, name], i) => {
    const isMe = id === table?.myCharacterId;
    return { id, name, look: i, hue: voiceHues[i % voiceHues.length]!, isMe, ...(isMe && sprite ? { sprite } : {}) };
  });
  const made = (mine.made ?? []).flatMap(({ id, creation }) =>
    creation.status === "confirmed" ? [{ id: creation.character ?? id, name: creation.name.confirmed ?? "", look: lookOf(id) }] : [],
  );
  const own = [...made, ...mine.imported.map((c) => ({ id: c.id, name: c.profile.displayName, look: lookOf(c.id) }))]
    .filter((c) => c.id !== table?.myCharacterId)
    .map((c): SceneCharacter => ({ ...c, hue: OWN_HUE, isMe: false }));
  // With no campaign, the newest of them is who you came in as.
  const me = table ? undefined : own.shift();
  return {
    party: me ? [{ ...me, isMe: true, ...(sprite ? { sprite } : {}) }] : party,
    atBar: own,
    unfinished: mine.made?.find((c) => c.creation.status !== "confirmed" && c.creation.turns.some((t) => t.reply))?.id ?? null,
  };
}

/**
 * Home: The Lantern, where everything is (docs/arrival.md), with what's waiting
 * on you under it. The first of those carries the candle, the single next
 * action on the page.
 */
export function Home({
  player,
  simulated,
  tables,
  actions,
  answered,
  alerts,
  loading,
  failed,
  onRetry,
}: {
  player: Player;
  simulated: boolean;
  tables: Table[];
  actions: UpNextAction[];
  answered: AnsweredNote[];
  alerts: Alerts;
  loading: boolean;
  /** Something here didn't load, so nothing on this page can claim to be the whole picture. */
  failed: boolean;
  onRetry: () => void;
}) {
  const mine = useMyCharacters(player.did, simulated);
  const mayHost = useMayHost();
  const hasTables = tables.length > 0;
  // Whoever is in the campaign that needs you, or else the last one you joined.
  const inWith = tables.find((t) => t.id === actions.find((a) => a.campaignId)?.campaignId) ?? tables[0];
  const sprite = mine.rpgActor?.actor?.sprite;
  // Until the campaigns load, don't stand someone up and then sit them down again.
  const { made, imported } = mine;
  const room = useMemo(() => (loading ? { party: [], atBar: [], unfinished: null } : whoIsIn(inWith, { made, imported }, sprite)), [loading, inWith, made, imported, sprite]);
  const title = loading
    ? "Come in"
    : actions[0]?.key.startsWith("episode:")
      ? "A new episode is out"
      : actions.length > 0
        ? "Your turn"
        : failed
          ? "Something didn't load"
          : hasTables
            ? "You're all caught up"
            : "Nobody's come for you yet";

  return (
    <Page style={{ paddingTop: 0 }}>
      <div style={{ margin: "0 -24px 18px" }}>
        <HomeRoom {...room} campaigns={tables.map((t) => t.id)} waiting={actions.some((a) => a.campaignId)} />
      </div>
      <header style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 16 }}>
        <p style={styles.eyebrow}>The Lantern</p>
        <h1 style={styles.h1}>{title}</h1>
      </header>
      {loading ? (
        <p style={styles.muted}>Checking for anything new…</p>
      ) : (
        <section style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {actions.map((a, i) => (
            <Sheet key={a.key} style={{ gap: 6 }}>
              <span style={styles.meta}>{a.context}</span>
              <h2 style={styles.h2}>{a.title}</h2>
              {a.body && <p style={styles.muted}>{a.body}</p>}
              <Button look={i === 0 ? "candle" : "compact"} href={a.href} style={{ alignSelf: "flex-start", marginTop: 10 }}>
                {a.cta}
              </Button>
            </Sheet>
          ))}

          {answered.length > 0 && (
            <div style={{ ...styles.card, display: "flex", flexDirection: "column", gap: 14 }}>
              {answered.map((a) => (
                <div key={a.id} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={styles.meta}>{a.title}</span>
                  <p style={styles.muted}>{a.note}</p>
                </div>
              ))}

              {/* They've done their part and the episode is next: the moment an alert is worth offering. */}
              {(alerts.state === "off" || alerts.state === "install") && <AlertsControl alerts={alerts} />}
            </div>
          )}

          {failed && <LoadFailed what="everything on this page" onRetry={onRetry} />}

          {!hasTables && !failed && (
            <Sheet style={{ gap: 6 }}>
              <h2 style={styles.h2}>{mayHost ? "Join a campaign, or host one" : "Join a campaign"}</h2>
              <p style={styles.muted}>Got a code from your DM? Use it to join.{mayHost && " Or host a campaign and be the DM yourself."}</p>
              <div style={{ ...styles.row, marginTop: 10 }}>
                {mayHost && (
                  <Button look={actions.length === 0 ? "candle" : "secondary"} href={path.create}>
                    {lines.host}
                  </Button>
                )}
                <Button look={actions.length === 0 && !mayHost ? "candle" : "secondary"} href={path.join}>
                  Join with a code
                </Button>
              </div>
            </Sheet>
          )}

          {hasTables && !failed && actions.length === 0 && answered.length === 0 && (
            <p style={styles.muted}>Your DM's next question will show up here.</p>
          )}
        </section>
      )}
    </Page>
  );
}
