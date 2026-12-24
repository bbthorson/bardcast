import { Button, SealMark } from "@bardcast/app-kit";
import { type Seal } from "@bardcast/brand";
import type { Player } from "@bardcast/domain";
import { Fragment } from "react";
import { path } from "../routes.js";
import type { Table } from "../tables.js";
import { Entry, SidePanel } from "./SidePanel.js";

/** Behind your seal, from the right: who you are, wherever you are. */
export function YouMenu({ player, seal, voice, tables, here, inCampaign, onSignOut, onClose }: { player: Player; seal: Seal; /** How their voice stands, in a few words. */ voice: string; tables: Table[]; /** The address they're at. */ here: string; inCampaign: string | undefined; onSignOut: () => void; onClose: () => void }) {
  // The character they're being right now first.
  const seats = tables.filter((t) => t.myCharacterId !== null).sort((a, b) => Number(b.id === inCampaign) - Number(a.id === inCampaign));
  return (
    <SidePanel
      side="right"
      label="You"
      onClose={onClose}
      heading={
        <span className="flex min-w-0 items-center gap-2.5">
          <SealMark seal={seal} size={44} rotate={-6} />
          <span className="font-display text-name leading-[1.2] wrap-anywhere">
            {/* A long handle breaks at its dots. */}
            {(player.handle ?? "You").split(/(?=\.)/).map((part, i) => (
              <Fragment key={i}>
                {i > 0 && <wbr />}
                {part}
              </Fragment>
            ))}
          </span>
        </span>
      }
    >
      {seats.map((t) => {
        const to = path.character(t.id, t.myCharacterId!);
        return <Entry key={t.id} on={here === to} title={t.names[t.myCharacterId!] ?? "Your character"} note={`Character sheet · ${t.campaign.title}`} href={to} />;
      })}
      <Entry on={here === path.characters} title="Your characters" note="Everyone you've made, and making someone new" href={path.characters} />
      <Entry on={here === path.voice} title="Your voice" note={voice} href={path.voice} />
      <Entry on={here === path.you} title="Seal and settings" note="Your seal, alerts and account" href={path.you} />
      <Entry on={here === path.data} title="Your data" note="What's yours and what's shared" href={path.data} />
      <div className="mt-auto flex flex-wrap gap-3 pt-5 pr-0 pb-0 pl-1">
        <Button
          look="quiet"
          onClick={() => {
            onClose();
            onSignOut();
          }}
        >
          Sign out
        </Button>
      </div>
    </SidePanel>
  );
}
