import { Button, Page, Sheet } from "@bardcast/app-kit";
import { voice as lines, voiceHues } from "@bardcast/brand";
import { answersOf, myQuestions, type ChatSummary, type Player, type RpgActorSpriteView } from "@bardcast/domain";
import { useMemo } from "react";
import { goingOn, newEpisodes, waitingOn, type Table } from "../tables.js";
import type { Alerts } from "../alerts.js";
import { AlertsControl } from "../components/AlertsControl.js";
import { HomeRoom } from "../components/place/HomeRoom.js";
import type { SceneCharacter } from "../components/place/PlaceScene.js";
import { useMyCharacters, type MyCharacters } from "../characters.js";
import { useMayHost } from "../hosting.js";
import { path } from "../routes.js";
import { LoadFailed } from "../ui.js";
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
 * What needs you now, derived from your tables. Order is
 * priority: episodes you haven't heard (the next question may follow from one),
 * then the DM's open questions to you, then campaigns your friends have started,
 * then whether your character may be seen on an invite, then tables you run with nobody in them. Your voice is asked for in the chat, when there's an episode to make.
 */
export function upNextActions(
  player: Player,
  tables: Table[],
  /** Questions answered since the page loaded, by their Antiphony uri. */
  sent: ReadonlySet<string>,
  /** Chapters played since the page loaded, by campaign. */
  heard: ReadonlyMap<string, number>,
  chats: ChatSummary[] = [],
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

  for (const t of goingOn(tables)) {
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

  // Only for somebody with nothing running there: joining another as well is theirs to go looking for.
  for (const chat of chats) {
    const open = chat.campaigns.filter((c) => !c.endedAt);
    const [join] = open.filter((c) => c.mayJoin);
    if (!join || open.some((c) => c.role)) continue;
    actions.push({
      key: `join:${chat.id}`,
      context: chat.name,
      title: `${join.title} is open to join`,
      cta: "See the group",
      href: path.group(chat.id),
    });
  }

  // Once: it's gone when they've said, either way.
  for (const chat of chats) {
    const name = chat.fire.ask && chat.members.find((m) => m.did === player.did)?.character?.name;
    if (!name) continue;
    actions.push({
      key: `fire:${chat.id}`,
      context: chat.name,
      title: `Can ${name} be at the fire?`,
      body: "When a friend opens an invite, your group is round a fire. Nobody's there unless they've said yes, and you can leave a line for whoever it is.",
      cta: "Have a look",
      href: path.group(chat.id),
    });
  }

  for (const t of goingOn(tables)) {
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
    }
  }

  return actions;
}

/** Campaigns where you've done your part and the chapter is still to come: who it's waiting on now. */
export function answeredNotes(player: Player, tables: Table[], sent: ReadonlySet<string>): AnsweredNote[] {
  return goingOn(tables).flatMap((t) => {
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
  tables: all,
  chats,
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
  chats: ChatSummary[];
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
  const tables = goingOn(all);
  const hasTables = tables.length > 0;
  const onRoad = chats.filter((c) => c.road?.open);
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
            : chats.length > 0
              ? "All quiet"
              : "Nobody's come for you yet";

  return (
    <Page className="pt-0">
      <div className="-mx-6 mb-4.5">
        <HomeRoom {...room} campaigns={tables.map((t) => t.id)} waiting={actions.some((a) => a.campaignId)} />
      </div>
      <header className="mb-4 flex flex-col gap-1.5">
        <p className="type-eyebrow">The Lantern</p>
        <h1 className="type-h1">{title}</h1>
      </header>
      {loading ? (
        <p className="type-muted">Checking for anything new…</p>
      ) : (
        <section className="flex flex-col gap-5">
          {actions.map((a, i) => (
            <Sheet key={a.key} className="gap-1.5">
              <span className="type-meta">{a.context}</span>
              <h2 className="type-h2">{a.title}</h2>
              {a.body && <p className="type-muted">{a.body}</p>}
              <Button look={i === 0 ? "next" : "compact"} href={a.href} className="mt-2.5 self-start">
                {a.cta}
              </Button>
            </Sheet>
          ))}

          {answered.length > 0 && (
            <div className="card flex flex-col gap-3.5">
              {answered.map((a) => (
                <div key={a.id} className="flex flex-col gap-0.5">
                  <span className="type-meta">{a.title}</span>
                  <p className="type-muted">{a.note}</p>
                </div>
              ))}

              {/* They've done their part and the episode is next: the moment an alert is worth offering. */}
              {(alerts.state === "off" || alerts.state === "install") && <AlertsControl alerts={alerts} />}
            </div>
          )}

          {failed && <LoadFailed what="everything on this page" onRetry={onRetry} />}

          {!hasTables &&
            !failed &&
            (onRoad.length > 0 ? onRoad : actions.length === 0 ? chats.slice(0, 1) : []).map((chat, i) => (
              <Sheet key={chat.id} className="gap-1.5">
                <h2 className="type-h2">{chat.name}</h2>
                <p className="type-muted">{chat.road?.open ? "Nothing's running just now, so everyone's on the road. Drop in and say something." : "You're not playing in anything just now. See who's here, and what there's been."}</p>
                <Button look={i === 0 && actions.length === 0 ? "next" : "compact"} href={chat.road?.open ? path.campaign(chat.road.id) : path.group(chat.id)} className="mt-2.5 self-start">
                  {chat.road?.open ? "Walk the road" : "See the group"}
                </Button>
              </Sheet>
            ))}

          {!hasTables && !failed && chats.length === 0 && (
            <Sheet className="gap-1.5">
              <h2 className="type-h2">{mayHost ? "Join a campaign, or host one" : "Join a campaign"}</h2>
              <p className="type-muted">Got a code from your DM? Use it to join.{mayHost && " Or host a campaign and be the DM yourself."}</p>
              <div className="mt-2.5 flex flex-wrap gap-3">
                {mayHost && (
                  <Button look={actions.length === 0 ? "next" : "secondary"} href={path.create}>
                    {lines.host}
                  </Button>
                )}
                <Button look={actions.length === 0 && !mayHost ? "next" : "secondary"} href={path.join}>
                  Join with a code
                </Button>
                <Button look="secondary" href={path.startGroup}>
                  Start a group
                </Button>
              </div>
            </Sheet>
          )}

          {hasTables && !failed && actions.length === 0 && answered.length === 0 && (
            <Sheet className="gap-1.5">
              <h2 className="type-h2">{inWith!.campaign.title}</h2>
              <p className="type-muted">Nobody's waiting on you. Drop in and say something.</p>
              <Button look="next" href={path.campaign(inWith!.id)} className="mt-2.5 self-start">
                Join the party
              </Button>
            </Sheet>
          )}

          {/* Not to somebody who hasn't said anything: there's nothing to hear back yet. */}
          {tables.some((t) => !t.newHere) && answered.length === 0 && (alerts.state === "off" || alerts.state === "install") && (
            <div className="card">
              <AlertsControl alerts={alerts} />
            </div>
          )}
        </section>
      )}
    </Page>
  );
}
