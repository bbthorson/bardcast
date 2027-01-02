import { Button, Field, Notice, Page, Sheet } from "@bardcast/app-kit";
import { voice } from "@bardcast/brand";
import { MAX_RUNNING, type Campaign, type ChatSummary, type Player } from "@bardcast/domain";
import { useState } from "react";
import { SUPPORT_EMAIL } from "../operator.js";
import { path } from "../routes.js";
import { createCampaignApi, createInviteApi } from "../api.js";
import { INVITE_SHOWS } from "../components/InviteShows.js";

/**
 * Create-a-campaign form. Persists the campaign on the orchestrator via
 * POST /api/campaigns. In a group they're in, everyone there can see it and join;
 * with a new one of its own, it mints an invite code and displays it to the DM.
 */
export function CreateCampaign({
  player,
  invited,
  chats,
  chatId,
  onBack,
  onCreated,
}: {
  player: Player;
  /** Whether they may host: start one with a new group. */
  invited: boolean;
  /** The groups they're in. */
  chats: ChatSummary[];
  /** The one they came from. */
  chatId: string | undefined;
  onBack: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState("");
  const [premise, setPremise] = useState("");
  const [calendar, setCalendar] = useState("");
  const [created, setCreated] = useState<{ id: string; campaign: Campaign; /** Without one, it's in a group they're in. */ inviteCode?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = chats.filter((c) => c.start === "yes");
  const cameFrom = chats.find((c) => c.id === chatId);
  const [picked, setPicked] = useState<string | null>(null);
  // Somebody who may not host has only the groups to choose from.
  const group = picked ?? (open.find((c) => c.id === chatId) ?? (invited ? undefined : open[0]))?.id ?? "";

  const canSubmit = title.trim().length > 0 && !loading;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setLoading(true);
    setError(null);

    try {
      const res = await createCampaignApi(
        {
          title: title.trim(),
          ...(premise.trim() ? { premise: premise.trim() } : {}),
          ...(calendar.trim() ? { calendar: calendar.trim() } : {}),
          ...(group ? { chatId: group } : {}),
        },
        player.did,
      );

      setCreated({ id: res.id, campaign: res.campaign, ...(group ? {} : { inviteCode: await createInviteApi(res.id, player.did) }) });
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create campaign. Make sure you're signed in and try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!created && cameFrom?.start === "full") {
    return (
      <Page back={onBack} title={voice.host} lede={`${cameFrom.name} has ${MAX_RUNNING} campaigns running, which is as many as there can be. One has to end first.`}>
        <Button look="next" href={path.group(cameFrom.id)}>
          See the group
        </Button>
      </Page>
    );
  }

  if (!created && !invited && open.length === 0) {
    return (
      <Page
        back={onBack}
        title={voice.host}
        lede="Hosting is by invitation while we get started. You can still play in any campaign you're invited to."
      >
        <div className="flex flex-wrap gap-3">
          <Button look="next" href={path.join}>
            Join with a code
          </Button>
          <Button look="sheet" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("I'd like to host a campaign")}`}>
            Ask to host
          </Button>
        </div>
      </Page>
    );
  }

  if (created) {
    const { inviteCode } = created;
    return (
      <Page
        back={onBack}
        eyebrow="Campaign created"
        title={created.campaign.title}
        lede={inviteCode ? "Send your players this link or code. They'll sign in, find out who they are and join. Then just talk: a story can wait." : "Everyone in the group can see it now, and join. We've let them know."}
      >
        {inviteCode && (
          <Sheet className="gap-1.5">
            <p className="type-label">Invite code</p>
            <p className="font-mono text-headline tracking-code wrap-anywhere">{inviteCode}</p>
            <p className="type-meta wrap-anywhere">{window.location.origin + path.joinWith(inviteCode)}</p>
            <p className="type-muted">{INVITE_SHOWS}</p>
          </Sheet>
        )}
        {/* Only hosts are asked, when they sign in, to let Bardcast keep a campaign in their account. */}
        {!invited && !created.campaign.space && (
          <p className="type-muted mt-4">A campaign's recordings can be kept in its DM's own account. To let Bardcast do that with yours, sign out and back in. Until then we look after them.</p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button look="next" href={path.campaign(created.id)}>
            Go to the campaign
          </Button>
          <Button look="sheet" href={path.dm(created.id)}>
            Open the DM console
          </Button>
        </div>
      </Page>
    );
  }

  return (
    <Page back={onBack} title={voice.host} lede="You'll be the DM. All you need is a title.">
      <form onSubmit={submit}>
        <Sheet>
          {open.length > 0 && (invited || open.length > 1) && (
            <Field label="Who's it for?" help={group ? "Everyone in the group can see it, and join." : "You'll get an invite to send them."}>
              {(control) => (
                <select {...control} className="field" value={group} onChange={(e) => setPicked(e.target.value)} disabled={loading}>
                  {open.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                  {invited && <option value="">A new group</option>}
                </select>
              )}
            </Field>
          )}
          <Field label="Campaign title">
            {(control) => <input {...control} className="field" placeholder="The Thornwood Vigil" value={title} onChange={(e) => setTitle(e.target.value)} disabled={loading} />}
          </Field>
          <Field label="Premise" optional>
            {(control) => (
              <textarea
                {...control}
                className="field h-auto min-h-27.5 resize-y px-4 py-3"
                placeholder="A hush has fallen over the northern woods, and the last patrol never came home…"
                value={premise}
                onChange={(e) => setPremise(e.target.value)}
                disabled={loading}
              />
            )}
          </Field>
          <Field label="In-world calendar" optional help="What people in your story call their calendar. Chapters are dated to suit it.">
            {(control) => <input {...control} className="field" placeholder="Reckoning of Ash" value={calendar} onChange={(e) => setCalendar(e.target.value)} disabled={loading} />}
          </Field>
          {error && <Notice tone="bad">{error}</Notice>}
          <Button type="submit" look="next" disabled={!canSubmit}>
            {loading ? "Creating…" : "Create campaign"}
          </Button>
        </Sheet>
      </form>
    </Page>
  );
}
