import { Button, Dialog, Notice } from "@bardcast/app-kit";
import type { DeletedCampaignDetail } from "@bardcast/domain";
import { useCallback, useEffect, useState } from "react";
import { deleteMineApi, fetchDeletedApi, savedChapterUrl } from "../../api.js";
import { countOf } from "../../names.js";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * A deleted campaign, before it goes for good: download its chapters, and choose
 * whether what you saved in your own account goes too (docs/deleting-a-campaign.md).
 */
export function DeletedDialog({ campaignId, title, onClose }: { campaignId: string; title: string; onClose: () => void }) {
  const [found, setFound] = useState<DeletedCampaignDetail | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => fetchDeletedApi(campaignId).then(setFound, (err: unknown) => setError(messageOf(err))), [campaignId]);
  useEffect(() => void load(), [load]);

  const deleteMine = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteMineApi(campaignId);
      setDone(true);
      await load();
    } catch (err) {
      setError(messageOf(err));
    }
    setSure(false);
    setBusy(false);
  };

  const mine = found && [found.mine.inAccount > 0 && countOf(found.mine.inAccount, "recording"), found.questions > 0 && countOf(found.questions, "question")].filter(Boolean).join(" and ");
  const them = found && found.mine.inAccount + found.questions === 1 ? "it" : "them";
  return (
    <Dialog label={title} className="w-dialog" onClose={onClose}>
      <div className="sheet">
        <h2 className="type-h2">{title}</h2>
        {!found && !error && <p className="type-small">Loading…</p>}
        {found && (
          <>
            <h3 className="type-h3">Chapters</h3>
            {found.chapters.length === 0 && <p className="type-muted">There aren't any to download.</p>}
            {found.chapters.length > 0 && (
              <ul className="flex flex-col gap-3">
                {found.chapters.map((ch) => (
                  <li key={ch.id} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 wrap-anywhere">
                      {ch.index}. {ch.title}
                    </span>
                    <Button href={savedChapterUrl(campaignId, ch.id)} download aria-label={`Download chapter ${ch.index}`}>
                      Download
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            <h3 className="type-h3">In your own account</h3>
            {done && !mine && <p className="type-muted">Deleted. Nothing from this campaign is left in your account.</p>}
            {!done && !mine && <p className="type-muted">Nothing you said here is in your own account.</p>}
            {mine && !sure && (
              <>
                <p className="type-muted">
                  You have {mine} there. We leave {them} alone unless you say so. Once the campaign is gone for good, we can't find {them} for you any more.
                </p>
                <Button look="danger" className="self-start" onClick={() => setSure(true)}>
                  Delete {them} from my account
                </Button>
              </>
            )}
            {mine && sure && (
              <>
                <p className="type-muted">Delete {mine} now? You can't undo this, even if the campaign is brought back.</p>
                <div className="flex flex-wrap gap-3">
                  <Button autoFocus onClick={() => setSure(false)} disabled={busy}>
                    Keep {them}
                  </Button>
                  <Button look="danger" onClick={() => void deleteMine()} disabled={busy}>
                    {busy ? "Deleting…" : "Yes, delete"}
                  </Button>
                </div>
              </>
            )}
            {(found.mine.onlyHere > 0 || found.mine.unsure) && (
              <p className="type-small">
                {found.mine.onlyHere > 0
                  ? `${countOf(found.mine.onlyHere, "recording")} of yours couldn't be saved in your account. ${found.mine.onlyHere === 1 ? "It goes" : "They go"} for good with the campaign.`
                  : "We couldn't check for recordings that aren't in your account. Any there are go for good with the campaign."}
              </p>
            )}
          </>
        )}
        {error && <Notice tone="bad">{error}</Notice>}
        <Button look="quiet" className="self-start" onClick={onClose}>
          Close
        </Button>
      </div>
    </Dialog>
  );
}
