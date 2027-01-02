import { Button, Notice } from "@bardcast/app-kit";
import type { ChatSummary } from "@bardcast/domain";
import { useState } from "react";
import { sitAtTheFireApi } from "../api.js";
import { MyLine } from "./MyLine.js";

/** What opening an invite shows somebody who hasn't signed in. Beside every invite there is to copy. */
export const INVITE_SHOWS = "Anyone with the link can see your group's name, who sent it, and the characters whose players have said yes, with any line they've left for whoever joins next. Nothing said in your campaigns or on the road, and nobody else who's here.";

/** The same, and whether your own character is one of them. */
export function InviteShows({ did, chat, onChanged }: { did: string; chat: ChatSummary; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = chat.members.find((m) => m.did === did)?.character?.name;
  const { mine, there } = chat.fire;
  const say = async (yes: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await sitAtTheFireApi(chat.id, yes);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sheet">
      <p className="type-muted">
        {INVITE_SHOWS} {there.length > 0 ? `If you sent one, they'd see ${new Intl.ListFormat("en").format(there)}.` : "Nobody has said yes yet."}
      </p>
      {name && mine === undefined && (
        <>
          <p>Can {name} be at the fire when a friend opens an invite? They'd see {name}'s name, and how they look.</p>
          <div className="flex flex-wrap gap-3">
            <Button disabled={busy} onClick={() => void say(true)}>
              Yes, {name} can be there
            </Button>
            <Button look="quiet" disabled={busy} onClick={() => void say(false)}>
              No
            </Button>
          </div>
        </>
      )}
      {name && mine !== undefined && (
        <div className="flex flex-wrap items-center gap-3">
          <p>{mine ? `You said ${name} can be at the fire.` : `You said no to ${name} being at the fire.`}</p>
          <Button look="quiet" disabled={busy} onClick={() => void say(!mine)}>
            {mine ? `Take ${name} away` : "Change to yes"}
          </Button>
        </div>
      )}
      {name && mine && <MyLine chatId={chat.id} name={name} left={chat.fire.line === true} onChanged={onChanged} />}
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  );
}
