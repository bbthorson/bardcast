import { Button, Notice, Page, RowLink, RowText, Sheet } from "@bardcast/app-kit";
import { voice } from "@bardcast/brand";
import type { ChatSummary, DeletedCampaignSummary } from "@bardcast/domain";
import { useState } from "react";
import { restoreCampaignApi } from "../api.js";
import { DeletedDialog } from "../components/campaign/DeletedDialog.js";
import { Lantern } from "../components/Lantern.js";
import { campaign } from "../fixtures/gawain.js";
import { useMayHost } from "../hosting.js";
import { path } from "../routes.js";
import { whereYouAre, type Table } from "../tables.js";
import { LoadFailed } from "../ui.js";

/** Out of the tavern door: a lantern on the road for each campaign you're in, lit where something's waiting, with your friends' others a step away. */
export function Campaigns({ tables, chats, deleted, waiting, loading, failed, onRetry }: { tables: Table[]; chats: ChatSummary[]; deleted: DeletedCampaignSummary[]; waiting: ReadonlySet<string>; loading: boolean; failed: boolean; onRetry: () => void }) {
  const mayHost = useMayHost();
  const none = !loading && !failed && tables.length === 0 && chats.length === 0 && deleted.length === 0;
  const alone = tables.filter((t) => !chats.some((chat) => chat.campaigns.some((c) => c.id === t.id)));
  const row = (ones: Table[]) =>
    [...ones]
      .sort((a, b) => Number(Boolean(a.campaign.endedAt)) - Number(Boolean(b.campaign.endedAt)))
      .map((t) => (
        <div key={t.id} className="flex items-center gap-3.5">
          <Lantern lit={waiting.has(t.id)} />
          <RowLink href={path.campaign(t.id)} title={t.campaign.title} note={`${waiting.has(t.id) ? "Something's waiting · " : ""}${t.isDm ? "You're the DM · " : ""}${whereYouAre(t)}`} />
        </div>
      ));
  return (
    <Page
      eyebrow="Out the door"
      title={none ? "Nobody's come for you yet" : "Your campaigns"}
      lede={none ? `When a DM sends you an invite, open it and you're in.${mayHost ? " Or host a campaign and be the DM yourself." : ""}` : undefined}
    >
      <div className="flex flex-col gap-3">
        {loading && <p className="type-muted">Loading your campaigns…</p>}
        {failed && <LoadFailed what="your campaigns" onRetry={onRetry} />}
        {chats.map((chat) => (
          <Sheet key={chat.id}>
            {row(tables.filter((t) => chat.campaigns.some((c) => c.id === t.id)))}
            {chat.road?.open && <RowLink href={path.campaign(chat.road.id)} title="On the road" note="Nothing's running, so your characters are just talking" />}
            <RowLink
              href={path.group(chat.id)}
              // A group is called after its first campaign until somebody renames it.
              title={chat.campaigns.some((c) => c.role && c.title === chat.name) ? "The group" : chat.name}
              note={`${chat.members.length === 1 ? "Only you" : `${chat.members.length} people`}${chat.campaigns.some((c) => c.mayJoin) ? " · a campaign to join" : ""}`}
            />
          </Sheet>
        ))}
        {/* Theirs still, in a group they've left. */}
        {alone.length > 0 && <Sheet>{row(alone)}</Sheet>}
        {deleted.map((gone) => (
          <Deleted key={gone.id} gone={gone} onRestored={onRetry} />
        ))}
        <div className="mt-2 flex flex-wrap gap-3">
          <Button look={none ? "next" : "sheet"} href={path.join}>
            Join with a code
          </Button>
          <Button look="sheet" href={path.startGroup}>
            Start a group
          </Button>
          {mayHost && (
            <Button look="sheet" href={path.create}>
              {voice.host}
            </Button>
          )}
        </div>
        {none && (
          <p className="type-muted mt-2">
            Want to see one first?{" "}
            <Button look="link" href={path.campaign(campaign.id)}>
              Look round a sample campaign
            </Button>
          </p>
        )}
      </div>
    </Page>
  );
}

/** One that's been deleted, until it's gone for good. */
function Deleted({ gone, onRestored }: { gone: DeletedCampaignSummary; onRestored: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const day = new Date(gone.goneAt).toLocaleDateString(undefined, { month: "long", day: "numeric" });

  const restore = async () => {
    setBusy(true);
    setError(null);
    try {
      await restoreCampaignApi(gone.id);
      onRestored();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <Sheet>
      <div className="flex flex-col gap-3">
        <RowText title={gone.title} note={`${gone.isDm ? "You" : "Your DM"} deleted this. It's gone for good on ${day}.`} />
        <div className="flex flex-wrap gap-3">
          {gone.isDm && (
            <Button onClick={() => void restore()} disabled={busy}>
              {busy ? "One moment…" : "Bring it back"}
            </Button>
          )}
          <Button look={gone.isDm ? "quiet" : "compact"} onClick={() => setOpen(true)}>
            Chapters and recordings
          </Button>
        </div>
      </div>
      {open && <DeletedDialog campaignId={gone.id} title={gone.title} onClose={() => setOpen(false)} />}
      {error && <Notice tone="bad">{error}</Notice>}
    </Sheet>
  );
}
