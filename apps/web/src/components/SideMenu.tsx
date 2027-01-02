import { Button, Logo } from "@bardcast/app-kit";
import { voice } from "@bardcast/brand";
import type { ChatSummary } from "@bardcast/domain";
import type { ReactNode } from "react";
import { campaign } from "../fixtures/gawain.js";
import { useMayHost } from "../hosting.js";
import { path } from "../routes.js";
import { goingOn, whereYouAre, type Table } from "../tables.js";
import { LoadFailed } from "../ui.js";
import { Entry, SidePanel } from "./SidePanel.js";

/**
 * The menu that slides in from the left: home, then your campaigns,
 * then the ways into another.
 */
export function SideMenu({
  onClose,
  tables,
  chats,
  loading,
  failed,
  onRetry,
  pending,
  waiting,
  here,
}: {
  onClose: () => void;
  tables: Table[];
  chats: ChatSummary[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  /** How many things are waiting at home. */
  pending: number;
  /** The campaigns with something waiting in them. */
  waiting: ReadonlySet<string>;
  /** Where they are now: "home", or a campaign's or a group's id. */
  here: string | undefined;
}) {
  const mayHost = useMayHost();
  const going = goingOn(tables);
  // A group with nothing of theirs running has no other way in from here.
  const quiet = chats.filter((c) => !c.campaigns.some((x) => x.role && !x.endedAt));
  return (
    <SidePanel side="left" label="Menu" heading={<Logo />} onClose={onClose}>
      <Entry on={here === "home"} title="The Lantern" note={pending > 0 ? "Home · your turn" : "Home · nothing waiting"} badge={pending > 0 && <Badge>{pending}</Badge>} href={path.home} />

      <h2 className="type-eyebrow px-3 pt-5 pb-1.5">Your campaigns</h2>
      {loading ? (
        <p className="type-muted px-3 py-0">Loading your campaigns…</p>
      ) : failed ? (
        <LoadFailed what="your campaigns" onRetry={onRetry} />
      ) : tables.length + chats.length > 0 ? (
        going.map((t) => (
          <Entry
            key={t.id}
            on={here === t.id}
            title={t.campaign.title}
            note={`${t.isDm ? "You're the DM · " : ""}${whereYouAre(t)}`}
            hand={waiting.has(t.id) ? "Your turn." : undefined}
            href={path.campaign(t.id)}
          />
        ))
      ) : (
        <Entry on={here === campaign.id} title={campaign.title} note="A sample campaign, to look around" href={path.campaign(campaign.id)} />
      )}

      {!loading && !failed && quiet.length > 0 && (
        <>
          <h2 className="type-eyebrow px-3 pt-5 pb-1.5">Your groups</h2>
          {quiet.map((c) => (
            <Entry
              key={c.id}
              on={here === c.id || (here !== undefined && here === c.road?.id)}
              title={c.name}
              note={c.road?.open ? "On the road" : c.campaigns.some((x) => x.mayJoin) ? "A campaign to join" : "You're not playing in anything here"}
              href={c.road?.open ? path.campaign(c.road.id) : path.group(c.id)}
            />
          ))}
        </>
      )}

      <div className="mt-auto flex flex-wrap gap-3 pt-5 pr-0 pb-0 pl-1">
        {mayHost && <Button href={path.create}>{voice.host}</Button>}
        <Button look="quiet" href={path.join}>
          Join with a code
        </Button>
      </div>
    </SidePanel>
  );
}

/** Something's waiting: how many, or just a dot. */
export function Badge({ children, className = "" }: { children?: ReactNode; className?: string }) {
  const dot = children === null || children === undefined;
  return (
    <span
      role={dot ? "img" : undefined}
      aria-label={dot ? "Something's waiting" : `${String(children)} waiting`}
      className={`flex-none rounded-full bg-sheet-bad text-center font-mono text-tick leading-4.5 text-words ${dot ? "h-2.5 min-w-2.5" : "h-4.5 min-w-4.5 px-1.25"} ${className}`}
    >
      {children}
    </span>
  );
}
