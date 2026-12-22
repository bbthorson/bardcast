import { Sheet } from "@bardcast/app-kit";
import { answersOf, myQuestions, type Player, type VoiceProfile } from "@bardcast/domain";
import { newEpisodes, waitingOn, type Table } from "../tables.js";
import type { Alerts } from "../alerts.js";
import { AlertsControl } from "../components/AlertsControl.js";
import { CAMP_HEIGHT } from "../components/Backdrop.js";
import { LoadFailed, styles } from "../ui.js";

export interface UpNextAction {
  key: string;
  /** The campaign it's in, if it's in one. */
  campaignId?: string;
  /** Small mono line above the title: where this comes from. */
  context: string;
  title: string;
  body?: string;
  cta: string;
  go: () => void;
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
  nav: { openCampaign: (id: string, episode?: number) => void; voice: () => void },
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
      go: () => nav.openCampaign(t.id, episode.index),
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
        go: () => nav.openCampaign(t.id),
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
        go: () => nav.openCampaign(t.id),
      });
    } else if (t.prompts.length === 0) {
      actions.push({
        key: `first-prompt:${t.id}`,
        campaignId: t.id,
        context: `${t.campaign.title} · you're the DM`,
        title: "Ask the party their first question",
        body: `${t.campaign.party.length} ${t.campaign.party.length === 1 ? "player is" : "players are"} ready when you are.`,
        cta: "Open the campaign",
        go: () => nav.openCampaign(t.id),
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
      go: nav.voice,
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

/**
 * Home: the things waiting on you. The first one carries the
 * candle (the single next action on the page). Behind them, the party is at its
 * fire (App.tsx draws it), and the page leaves room to see it.
 */
export function UpNext({
  player,
  actions,
  answered,
  alerts,
  loading,
  failed,
  onRetry,
  hasTables,
  onCreate,
  onJoin,
}: {
  player: Player;
  actions: UpNextAction[];
  answered: AnsweredNote[];
  alerts: Alerts;
  loading: boolean;
  /** Something here didn't load, so nothing on this page can claim to be the whole picture. */
  failed: boolean;
  onRetry: () => void;
  hasTables: boolean;
  onCreate: () => void;
  onJoin: () => void;
}) {
  const name = player.handle ?? player.did;

  return (
    <div style={{ ...styles.page, paddingTop: 12, paddingBottom: CAMP_HEIGHT + 24 }}>
      <p style={styles.eyebrow}>Up next</p>
      <h1 style={{ ...styles.h1, overflowWrap: "anywhere" }}>
        {loading ? `Welcome back, ${name}` : actions[0]?.key.startsWith("episode:") ? "A new episode is out" : actions.length > 0 ? "Your turn" : failed ? "Something didn't load" : "You're all caught up"}
      </h1>

      {loading ? (
        <p style={styles.muted}>Checking for anything new…</p>
      ) : (
        <section style={{ display: "flex", flexDirection: "column", gap: 20, marginTop: 16 }}>
          {actions.map((a, i) => (
            <Sheet key={a.key} style={{ gap: 6 }}>
              <span style={styles.meta}>{a.context}</span>
              <h2 style={{ ...styles.h2, margin: "2px 0 0" }}>{a.title}</h2>
              {a.body && <p style={{ ...styles.muted, margin: 0 }}>{a.body}</p>}
              <div style={{ marginTop: 10 }}>
                <button style={i === 0 ? styles.candle : styles.compact} onClick={a.go}>
                  {a.cta}
                </button>
              </div>
            </Sheet>
          ))}

          {answered.length > 0 && (
            <div style={{ ...styles.card, display: "flex", flexDirection: "column", gap: 14 }}>
              {answered.map((a) => (
                <div key={a.id} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={styles.meta}>{a.title}</span>
                  <p style={{ ...styles.muted, margin: 0 }}>{a.note}</p>
                </div>
              ))}

              {/* They've done their part and the episode is next: the moment an alert is worth offering. */}
              {(alerts.state === "off" || alerts.state === "install") && <AlertsControl alerts={alerts} />}
            </div>
          )}

          {failed && <LoadFailed what="everything on this page" onRetry={onRetry} />}

          {!hasTables && !failed && (
            <Sheet style={{ gap: 6 }}>
              <h2 style={styles.h2}>Join or start a campaign</h2>
              <p style={{ ...styles.muted, margin: 0 }}>
                Got a code from your DM? Use it to join. Or start a campaign and run it yourself.
              </p>
              <div style={{ ...styles.row, marginTop: 10 }}>
                <button style={actions.length === 0 ? styles.candle : styles.secondary} onClick={onCreate}>
                  Start a campaign
                </button>
                <button style={styles.secondary} onClick={onJoin}>
                  Join with a code
                </button>
              </div>
            </Sheet>
          )}

          {hasTables && !failed && actions.length === 0 && answered.length === 0 && (
            <p style={styles.muted}>Your DM's next question will show up here.</p>
          )}
        </section>
      )}
    </div>
  );
}
