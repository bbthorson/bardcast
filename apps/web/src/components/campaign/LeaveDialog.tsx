import { Button, Dialog, Notice } from "@bardcast/app-kit";
import type { LeavingPreview } from "@bardcast/domain";
import { useEffect, useState } from "react";
import { fetchLeavingApi, leaveApi, type Leaving } from "../../api.js";

const recordings = (n: number) => (n === 1 ? "1 recording" : `${n} recordings`);

/**
 * Leaving a campaign or a whole group, or as its DM or admin taking somebody out. Says what goes
 * and what stays before anything does (docs/campaign-recordings.md, "Decision 2").
 */
export function LeaveDialog({
  from,
  name,
  did,
  removing,
  onClose,
  onDone,
}: {
  from: Leaving;
  /** What it's called. */
  name: string;
  /** Who's going. */
  did: string;
  /** The player's name, when somebody else is taking them out. */
  removing?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const group = "chatId" in from;
  const id = group ? from.chatId : from.campaignId;
  const [preview, setPreview] = useState<LeavingPreview | null>(null);
  const [deleteToo, setDeleteToo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchLeavingApi(group ? { chatId: id } : { campaignId: id }, did)
      // Not knowing is worth saying, and no reason to keep anyone in.
      .catch((): LeavingPreview => ({ inAccount: 0, onlyHere: 0, unsure: true }))
      .then((found) => {
        if (!cancelled) setPreview(found);
      });
    return () => {
      cancelled = true;
    };
  }, [group, id, did]);

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await leaveApi(from, did, { deleteRecordings: deleteToo });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
      return;
    }
    onDone();
  };

  const whose = removing ? "their" : "your";
  const title = removing ? `Remove ${removing} from ${name}?` : `Leave ${name}?`;
  return (
    <Dialog label={title} className="w-dialog" onClose={onClose}>
      <div className="sheet">
        <h2 className="type-h2">{title}</h2>
        <p className="type-muted">
          {removing
            ? `${group ? "They leave every campaign in the group. " : ""}What they've said goes from the chat, for you and the party, and new chapters won't use it or their voice. Chapters already told stay.`
            : `${group ? "You leave every campaign in the group. " : ""}What you've said goes from the chat, for everyone, and new chapters won't use it or your voice. Chapters already told stay. Your character is still yours.`}
        </p>
        <p className="type-small">
          {removing
            ? group
              ? "Any campaign they're the DM of ends. Invite links already sent stop working, so make a new one for anyone still to join."
              : "They're still in the group, but can't join this campaign again unless you let them, from the console."
            : group
              ? "You'd need a new invite to come back."
              : "You're still in the group, so you can join again from there."}
        </p>
        {preview === null && <p className="type-small">Checking what {removing ? "they've" : "you've"} recorded…</p>}
        {preview && (preview.onlyHere > 0 || preview.unsure) && (
          <Notice tone="bad" sheet>
            {preview.onlyHere > 0
              ? `${recordings(preview.onlyHere)} couldn't be saved in ${whose} own account, so ours is the only copy. ${removing ? "This" : "Leaving"} deletes ${preview.onlyHere === 1 ? "it" : "them"} for good.`
              : `We couldn't check where all of ${whose} recordings are. Any that aren't in ${whose} own account are deleted for good.`}
          </Notice>
        )}
        {preview && preview.inAccount > 0 && removing && <p className="type-small">{recordings(preview.inAccount)} in their own account will still be there. Only they can delete {preview.inAccount === 1 ? "it" : "them"}.</p>}
        {preview && preview.inAccount > 0 && !removing && (
          <div className="flex flex-col gap-1.5">
            <label className="flex min-h-11 items-center gap-2.5 text-button-small">
              <input type="checkbox" checked={deleteToo} disabled={busy} onChange={(e) => setDeleteToo(e.target.checked)} className="size-4.5 accent-on-good" />
              Delete {recordings(preview.inAccount)} from my account too
            </label>
            <p className="type-small">If you keep {preview.inAccount === 1 ? "it" : "them"}, your DM could still open {preview.inAccount === 1 ? "it" : "them"} there with another app.</p>
          </div>
        )}
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="flex flex-wrap gap-3">
          {/* The safe choice takes focus, so a second tap or Enter doesn't take anyone out. */}
          <Button autoFocus onClick={onClose} disabled={busy}>
            {removing ? "Keep them in" : "Stay"}
          </Button>
          <Button look="danger" onClick={() => void go()} disabled={busy || preview === null}>
            {busy ? "One moment…" : removing ? "Remove them" : "Leave"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
