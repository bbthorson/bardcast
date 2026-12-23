import { Button, Page, RowLink, SealMark, Section, Sheet } from "@bardcast/app-kit";
import { on } from "@bardcast/brand";
import type { Player } from "@bardcast/domain";
import { useMemo } from "react";
import type { Alerts } from "../alerts.js";
import { AlertsControl } from "../components/AlertsControl.js";
import { HostList } from "../components/HostList.js";
import { FailureList } from "../components/FailureList.js";
import { PressSeal } from "../components/PressSeal.js";
import { path } from "../routes.js";
import { playerSeal, type MySeal } from "../seal.js";
import { Dot, styles } from "../ui.js";
import { voiceStanding, type useVoiceClone } from "../voice.js";

/**
 * Behind your seal, and by the tavern fire: your voice, your seal, alerts and your
 * account. Your characters are at the bar (Characters.tsx).
 */
export function You({
  player,
  voice,
  mySeal,
  alerts,
  simulated,
  onSignOut,
}: {
  player: Player;
  voice: ReturnType<typeof useVoiceClone>;
  mySeal: MySeal;
  alerts: Alerts;
  simulated: boolean;
  onSignOut: () => void;
}) {
  const seal = useMemo(() => playerSeal(player.did, mySeal.imprint, { hue: 35, bars: 36 }), [player.did, mySeal.imprint]);
  const status = voice.profile?.status ?? "unlinked";

  return (
    <Page>
      <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        <header style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <SealMark seal={seal} size={56} rotate={-6} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <p style={styles.eyebrow}>You</p>
            <h1 style={{ ...styles.h1, fontSize: 28, marginTop: 4 }}>{player.handle ?? player.did}</h1>
          </div>
        </header>

        <Sheet>
          <RowLink href={path.characters} title="Your characters" more="At the bar" note="everyone you've made, and making someone new" />
        </Sheet>

        <Section title="Voice">
          <Sheet>
            <RowLink
              href={path.voice}
              title="Your voice"
              more="Manage"
              note={
                <>
                  <Dot tone={status === "unlinked" ? on.dim : on.good} />
                  {voiceStanding(voice)}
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
          <>
            <Section title="Who can host">
              <Sheet>
                <HostList />
              </Sheet>
            </Section>
            <Section title="What went wrong">
              <Sheet>
                <FailureList />
              </Sheet>
            </Section>
          </>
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
