import { Button, Field, Notice, Page, RowLink, RowText, SealMark, Section, Sheet } from "@bardcast/app-kit";
import { on } from "@bardcast/brand";
import { SRD_CLASS_INDEXES, type Player, type SrdClass, type VoiceProfile } from "@bardcast/domain";
import { useMemo, useState } from "react";
import type { Alerts } from "../alerts.js";
import { useMyCharacters, type MyCharacters } from "../characters.js";
import { AlertsControl } from "../components/AlertsControl.js";
import { FailureList } from "../components/FailureList.js";
import { PressSeal } from "../components/PressSeal.js";
import { RpgActorSprite } from "../components/RpgActorSprite.js";
import { creations } from "../creations.js";
import { path } from "../routes.js";
import { playerSeal, type MySeal } from "../seal.js";
import type { Table } from "../tables.js";
import { Dot, LoadFailed, styles } from "../ui.js";
import type { useVoiceClone } from "../voice.js";

const VOICE_LABEL: Record<VoiceProfile["status"], string> = {
  unlinked: "not set up yet",
  ivc: "ready",
  pvc: "ready · professional clone",
};

/**
 * Behind your seal: your characters (made in session zero, and any still being made),
 * who you are at each table, your voice seal, and account settings
 * (docs/character-creation.md, "Navigation").
 */
export function You({
  player,
  tables,
  tablesFailed,
  onRetryTables,
  voice,
  mySeal,
  alerts,
  simulated,
  onStarted,
  onSignOut,
}: {
  player: Player;
  tables: Table[];
  tablesFailed: boolean;
  onRetryTables: () => void;
  voice: ReturnType<typeof useVoiceClone>;
  mySeal: MySeal;
  alerts: Alerts;
  simulated: boolean;
  /** They began a new character. */
  onStarted: (creationId: string) => void;
  onSignOut: () => void;
}) {
  const mine = useMyCharacters(player.did, simulated);
  const seal = useMemo(() => playerSeal(player.did, mySeal.imprint, { hue: 35, bars: 36 }), [player.did, mySeal.imprint]);
  const playing = tables.filter((t) => !t.isDm);
  const running = tables.length - playing.length;
  const status = voice.profile?.status ?? "unlinked";
  const sprite = mine.rpgActor?.actor?.sprite;

  return (
    <Page>
      <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        <header style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <SealMark seal={seal} size={56} rotate={-6} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <p style={styles.eyebrow}>You</p>
            <h1 style={{ ...styles.h1, fontSize: 28, marginTop: 4 }}>{player.handle ?? player.did}</h1>
          </div>
          {sprite && <RpgActorSprite sprite={sprite} size={48} alt={`${player.handle ?? "Your"} rpg.actor sprite`} />}
        </header>

        <Characters did={player.did} simulated={simulated} mine={mine} onStarted={onStarted} />
        <FromRpgActor player={player} mine={mine} />

        <Section title="In your campaigns">
          {tablesFailed ? (
            <LoadFailed what="your campaigns" onRetry={onRetryTables} />
          ) : playing.length > 0 ? (
            playing.map((t) => (
              <Sheet key={t.id}>
                <RowLink href={path.character(t.id, t.myCharacterId ?? player.did)} title={t.campaign.title} note="your character sheet in this campaign" />
              </Sheet>
            ))
          ) : (
            <p style={styles.muted}>You haven't joined a campaign yet. Ask your DM for an invite link.</p>
          )}
          {running > 0 && (
            <p style={styles.meta}>
              You run {running} {running === 1 ? "campaign" : "campaigns"} as DM.
            </p>
          )}
        </Section>

        <Section title="Voice">
          <Sheet>
            <RowLink
              href={path.voice}
              title="Your voice"
              more="Manage"
              note={
                <>
                  <Dot tone={status === "unlinked" ? on.dim : on.good} />
                  {voice.loadFailed ? "couldn't load" : VOICE_LABEL[status]}
                </>
              }
            />
          </Sheet>
        </Section>

        {/* Not until we know whether they have one: pressing would replace it. */}
        {mySeal.imprint !== undefined && (
          <Section title="Your seal">
            <Sheet>
              <PressSeal did={player.did} mine={mySeal} />
            </Sheet>
          </Section>
        )}

        {alerts.state !== "hidden" && (
          <Section title="Alerts">
            <Sheet>
              <AlertsControl alerts={alerts} />
            </Sheet>
          </Section>
        )}

        {alerts.operator && (
          <Section title="What went wrong">
            <Sheet>
              <FailureList />
            </Sheet>
          </Section>
        )}

        <Section title="Account">
          <Sheet style={{ gap: 10 }}>
            <span style={styles.meta}>signed in with AT Protocol{simulated ? " · demo session" : ""}</span>
            <span style={{ ...styles.meta, color: on.text, overflowWrap: "anywhere" }}>{player.did}</span>
            <div style={styles.row}>
              <Button href={path.data}>Your data</Button>
              <Button onClick={onSignOut}>Sign out</Button>
            </div>
          </Sheet>
        </Section>
      </div>
    </Page>
  );
}

/** Everyone they've made, or are part way through making, and a way to make another. */
function Characters({ did, simulated, mine, onStarted }: { did: string; simulated: boolean; mine: MyCharacters; onStarted: (creationId: string) => void }) {
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const none = mine.made?.length === 0 && mine.imported.length === 0;

  async function make() {
    setMaking(true);
    setError(null);
    try {
      onStarted((await creations.start(did)).id);
    } catch (err) {
      setError(simulated ? "Making a character needs the real table, not the demo." : (err as Error).message);
      setMaking(false);
    }
  }

  return (
    <Section title="Your characters">
      {mine.failed && <LoadFailed what="your characters" onRetry={mine.retry} />}
      {mine.made?.map(({ id, creation }) => {
        const kept = creation.status === "confirmed";
        return (
          <Sheet key={id} style={{ gap: 10 }}>
            <RowLink
              href={path.creation(id)}
              title={creation.name.confirmed ?? creation.name.heard ?? "Someone new"}
              note={kept ? (creation.card?.concept ?? "yours") : creation.status === "ready" ? "ready to meet" : "pick up where you left off"}
            />
            {kept && creation.character && (
              <>
                <InYourAccount characterId={creation.character} name={creation.name.confirmed ?? "them"} mine={mine} />
                <SyncToRpgActor characterId={creation.character} syncing={mine.syncing} />
              </>
            )}
          </Sheet>
        );
      })}
      {mine.imported.map((c) => (
        <Sheet key={c.id} style={{ gap: 10 }}>
          <RowText title={c.profile.displayName} note={`level ${c.level} · ${c.profile.concept || "ready to play"}`} />
          <InYourAccount characterId={c.id} name={c.profile.displayName} mine={mine} />
          <SyncToRpgActor characterId={c.id} syncing={mine.syncing} />
        </Sheet>
      ))}
      {mine.syncing.error && (
        <Notice tone="bad" sheet>
          {mine.syncing.error}
        </Notice>
      )}
      <Button look={none ? "candle" : "paper"} style={{ alignSelf: "flex-start" }} disabled={making} onClick={() => void make()}>
        {making ? "Getting started…" : "Make a character"}
      </Button>
      {error && (
        <Notice tone="bad" sheet>
          {error}
        </Notice>
      )}
    </Section>
  );
}

/** Whether this character is in their own account, and the yes it needs first: anyone can read what's there. */
function InYourAccount({ characterId, name, mine }: { characterId: string; name: string; mine: MyCharacters }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const account = mine.account.get(characterId);
  if (!account) return null;
  if (account !== "ask") {
    return (
      <p role="status" style={{ ...styles.meta, display: "flex", alignItems: "baseline", gap: 8, margin: 0 }}>
        <Dot tone={account === "saved" ? on.good : on.dim} />
        {account === "saved"
          ? "in your own account"
          : account === "saving"
            ? "on the way to your own account"
            : `sign out and back in, and we'll save ${name} to your own account`}
      </p>
    );
  }

  async function agree() {
    setBusy(true);
    setError(null);
    try {
      await mine.agree(characterId);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
      <p style={styles.muted}>
        Only Bardcast has {name}. Save them to your own account and they're yours to take anywhere. Anyone will be able to see who they are and their
        character sheet, but never your recordings.
      </p>
      <Button disabled={busy} onClick={() => void agree()}>
        {busy ? "Saving…" : "Save publicly to my account"}
      </Button>
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  );
}

function SyncToRpgActor({ characterId, syncing }: { characterId: string; syncing: MyCharacters["syncing"] }) {
  const busy = syncing.busy === characterId;
  const done = syncing.done === characterId;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <Button disabled={busy} onClick={() => void syncing.run(characterId)}>
        {busy ? "Syncing to rpg.actor…" : done ? "Synced to rpg.actor" : "Sync to rpg.actor"}
      </Button>
    </div>
  );
}

/** Who they are on rpg.actor, if anyone, and bringing them here. */
function FromRpgActor({ player, mine }: { player: Player; mine: MyCharacters }) {
  const [fallbackClass, setFallbackClass] = useState<SrdClass>("fighter");
  const actor = mine.rpgActor?.actor;
  if (!actor) return null;
  const draft = mine.rpgActor?.importDraft ?? null;
  const keepsakes = actor.equipment.filter((item) => item.verified).length;
  const about = draft ? [draft.species, draft.class ?? actor.dnd?.identity?.class, `lvl ${draft.level}`].filter(Boolean).join(" · ") : "sprite linked on your PDS";

  return (
    <Section title="From rpg.actor">
      <Sheet style={{ gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {actor.sprite && <RpgActorSprite sprite={actor.sprite} size={48} alt="Your rpg.actor sprite" />}
          <RowText
            title={draft?.displayName ?? player.handle ?? "rpg.actor character"}
            note={`${about}${keepsakes > 0 ? ` · ${keepsakes} verified ${keepsakes === 1 ? "keepsake" : "keepsakes"}` : ""}`}
          />
        </div>
        {draft && !draft.class && (
          <Field label="SRD 5.2 class">
            {(control) => (
              <select {...control} value={fallbackClass} onChange={(e) => setFallbackClass(e.target.value as SrdClass)} style={styles.input}>
                {SRD_CLASS_INDEXES.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {draft && <p style={styles.muted}>We'll save the character we make from it to your own account too, where anyone can see it.</p>}
        {draft && (
          <Button
            style={{ alignSelf: "flex-start" }}
            disabled={mine.importing.busy}
            onClick={() => void mine.importing.run({ displayName: draft.displayName ?? player.handle ?? "Adventurer", ...(draft.class ? {} : { class: fallbackClass }) })}
          >
            {mine.importing.busy ? "Importing…" : "Import from rpg.actor"}
          </Button>
        )}
        {mine.importing.error && <Notice tone="bad">{mine.importing.error}</Notice>}
      </Sheet>
    </Section>
  );
}
