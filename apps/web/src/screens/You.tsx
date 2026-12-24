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
import { Dot } from "../ui.js";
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
      <div className="flex flex-col gap-7">
        <header className="flex items-center gap-4">
          <SealMark seal={seal} size={56} rotate={-6} />
          <div className="min-w-0 flex-1">
            <p className="type-eyebrow">You</p>
            <h1 className="type-h1 mt-1 text-title">{player.handle ?? player.did}</h1>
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
          <Sheet className="gap-2.5">
            <span className="type-meta">signed in with AT Protocol{simulated ? " · demo session" : ""}</span>
            <span className="type-meta wrap-anywhere text-on">{player.did}</span>
            <div className="flex flex-wrap gap-3">
              <Button href={path.data}>Your data</Button>
              <Button onClick={onSignOut}>Sign out</Button>
            </div>
          </Sheet>
        </Section>
      </div>
    </Page>
  );
}
