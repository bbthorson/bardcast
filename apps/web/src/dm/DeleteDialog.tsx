import { Button, Dialog, Notice } from "@bardcast/app-kit";
import { DELETED_KEPT_DAYS } from "@bardcast/domain";
import { useState } from "react";
import { deleteCampaignApi } from "../api.js";

/** The DM deleting their campaign. Says what happens first (docs/deleting-a-campaign.md). */
export function DeleteDialog({ campaignId, campaignTitle, onClose, onDone }: { campaignId: string; campaignTitle: string; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteCampaignApi(campaignId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
      return;
    }
    onDone();
  };

  const title = `Delete ${campaignTitle}?`;
  return (
    <Dialog label={title} className="w-dialog" onClose={onClose}>
      <div className="sheet">
        <h2 className="type-h2">{title}</h2>
        <p className="type-muted">
          Nobody will be able to open it, you included, and its invites stop working. We'll tell your players. You have {DELETED_KEPT_DAYS} days to bring it back, from your list of campaigns. After that
          its chapters and everything else in it are deleted for good.
        </p>
        <p className="type-small">Players keep their characters, and any recordings in their own accounts.</p>
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="flex flex-wrap gap-3">
          {/* The safe choice takes focus, so a second tap or Enter doesn't delete anything. */}
          <Button autoFocus onClick={onClose} disabled={busy}>
            Keep it
          </Button>
          <Button look="danger" onClick={() => void go()} disabled={busy}>
            {busy ? "One moment…" : "Delete campaign"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
