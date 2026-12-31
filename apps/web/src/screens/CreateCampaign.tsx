import { Button, Field, Notice, Page, Sheet } from "@bardcast/app-kit";
import { voice } from "@bardcast/brand";
import type { Campaign, Player } from "@bardcast/domain";
import { useState } from "react";
import { SUPPORT_EMAIL } from "../operator.js";
import { path } from "../routes.js";
import { createCampaignApi, createInviteApi } from "../api.js";

/**
 * Create-a-campaign form. Persists the campaign on the orchestrator via
 * POST /api/campaigns, mints an invite code, and displays it to the DM.
 */
export function CreateCampaign({
  player,
  invited,
  onBack,
  onCreated,
}: {
  player: Player;
  /** Whether they may host. */
  invited: boolean;
  onBack: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState("");
  const [premise, setPremise] = useState("");
  const [calendar, setCalendar] = useState("");
  const [created, setCreated] = useState<{ id: string; campaign: Campaign; inviteCode: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        },
        player.did,
      );

      const inviteCode = await createInviteApi(res.id, player.did);
      setCreated({ id: res.id, campaign: res.campaign, inviteCode });
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create campaign. Make sure you're signed in and try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!invited) {
    return (
      <Page
        back={onBack}
        title={voice.host}
        lede="Hosting is by invitation while we get started. You can still play in any campaign a DM invites you to."
      >
        <div className="flex flex-wrap gap-3">
          <Button look="candle" href={path.join}>
            Join with a code
          </Button>
          <Button look="paper" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("I'd like to host a campaign")}`}>
            Ask to host
          </Button>
        </div>
      </Page>
    );
  }

  if (created) {
    const shareUrl = window.location.origin + path.joinWith(created.inviteCode);
    return (
      <Page back={onBack} eyebrow="Campaign created" title={created.campaign.title} lede="Send your players this link or code. They'll sign in, find out who they are and join. Then just talk: a story can wait.">
        <Sheet className="gap-1.5">
          <p className="type-label">Invite code</p>
          <p className="font-mono text-headline tracking-code wrap-anywhere">{created.inviteCode}</p>
          <p className="type-meta wrap-anywhere">{shareUrl}</p>
        </Sheet>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button look="candle" href={path.campaign(created.id)}>
            Go to the campaign
          </Button>
          <Button look="paper" href={path.dm(created.id)}>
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
          <Button type="submit" look="candle" disabled={!canSubmit}>
            {loading ? "Creating…" : "Create campaign"}
          </Button>
        </Sheet>
      </form>
    </Page>
  );
}
