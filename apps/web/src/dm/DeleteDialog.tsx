import { Button, Dialog, Notice } from "@bardcast/app-kit";
import { DELETED_KEPT_DAYS, type DeletingPreview } from "@bardcast/domain";
import { useEffect, useState } from "react";
import { deleteCampaignApi, fetchDeletingApi } from "../api.js";
import { countOf } from "../names.js";

/** The DM deleting their campaign. Says what happens first (docs/deleting-a-campaign.md). */
export function DeleteDialog({ campaignId, campaignTitle, onClose, onDone }: { campaignId: string; campaignTitle: string; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [preview, setPreview] = useState<DeletingPreview | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchDeletingApi(campaignId)
      // Not knowing is worth saying, and no reason to make them keep it.
      .catch((): DeletingPreview => ({ chapters: 0, recordings: 0, onlyHere: 0, unsure: true }))
      .then((found) => {
        if (!cancelled) setPreview(found);
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId]);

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
          it's all deleted for good.
        </p>
        {preview === null ? (
          <p className="type-small">Checking what's in it…</p>
        ) : (
          <>
            {!preview.unsure && <p>It has {countOf(preview.chapters, "chapter")} and {countOf(preview.recordings, "recording")}.</p>}
            {(preview.onlyHere > 0 || preview.unsure) && (
              <Notice tone="bad" sheet>
                {preview.unsure
                  ? "We couldn't count everything in it. Any recordings that aren't in somebody's own account will be gone for good."
                  : `${countOf(preview.onlyHere, "recording")} couldn't be saved in anybody's own account, so ours ${preview.onlyHere === 1 ? "is the only copy" : "are the only copies"}.`}
              </Notice>
            )}
          </>
        )}
        <p className="type-small">
          Until then everyone can download the chapters they could hear. Players keep their characters. What's in anybody's own account stays there, your questions too, unless they choose to delete
          it, from the same list.
        </p>
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="flex flex-wrap gap-3">
          {/* The safe choice takes focus, so a second tap or Enter doesn't delete anything. */}
          <Button autoFocus onClick={onClose} disabled={busy}>
            Keep it
          </Button>
          <Button look="danger" onClick={() => void go()} disabled={busy || preview === null}>
            {busy ? "One moment…" : "Delete campaign"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
