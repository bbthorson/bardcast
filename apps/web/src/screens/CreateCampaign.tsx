import { Button, Field, Notice, Page, Sheet } from "@bardcast/app-kit";
import { font, voice } from "@bardcast/brand";
import type { Campaign, Player } from "@bardcast/domain";
import { useState } from "react";
import { SUPPORT_EMAIL } from "../operator.js";
import { path } from "../routes.js";
import { styles } from "../ui.js";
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
        <div style={styles.row}>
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
      <Page back={onBack} eyebrow="Campaign created" title={created.campaign.title} lede="Send your players this link or code. They'll sign in, pick a character and join.">
        <Sheet style={{ gap: 6 }}>
          <p style={styles.label}>Invite code</p>
          <p style={{ fontFamily: font.mono, fontSize: 24, letterSpacing: "0.12em", margin: 0, overflowWrap: "anywhere" }}>{created.inviteCode}</p>
          <p style={{ ...styles.meta, overflowWrap: "anywhere" }}>{shareUrl}</p>
        </Sheet>
        <div style={{ ...styles.row, alignItems: "center", marginTop: 16 }}>
          <Button look="candle" href={path.dm(created.id)}>
            Open the DM console
          </Button>
          <Button look="paper" href={path.campaign(created.id)}>
            View campaign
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
            {(control) => <input {...control} style={styles.input} placeholder="The Thornwood Vigil" value={title} onChange={(e) => setTitle(e.target.value)} disabled={loading} />}
          </Field>
          <Field label="Premise" optional>
            {(control) => (
              <textarea
                {...control}
                style={{ ...styles.input, height: "auto", minHeight: 110, padding: "12px 16px", resize: "vertical" }}
                placeholder="A hush has fallen over the northern woods, and the last patrol never came home…"
                value={premise}
                onChange={(e) => setPremise(e.target.value)}
                disabled={loading}
              />
            )}
          </Field>
          <Field label="Calendar name" optional>
            {(control) => <input {...control} style={styles.input} placeholder="Reckoning of Ash" value={calendar} onChange={(e) => setCalendar(e.target.value)} disabled={loading} />}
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
