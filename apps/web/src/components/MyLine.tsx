import { AnswerRecorder, Button, Notice } from "@bardcast/app-kit";
import { MAX_LINE_DURATION_MS } from "@bardcast/domain";
import { useState } from "react";
import { leaveLineApi, myLineUrl, takeLineDownApi } from "../api.js";

/** What your character says at the fire to whoever joins next: leave it, hear it, change it, take it down. */
export function MyLine({ chatId, name, left, onChanged }: { chatId: string; name: string; /** There's one there already. */ left: boolean; onChanged: () => void }) {
  const [talking, setTalking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** So a new one isn't played from the old one's place. */
  const [take, setTake] = useState(0);

  if (talking) {
    return (
      <div className="flex flex-col gap-2.5">
        <p className="font-display text-ask">Say something for whoever comes down the road next.</p>
        <p className="type-small">
          Ten seconds at most, as {name}. Anyone with your group's invite link can hear this, and see {name}'s name and how they look.
        </p>
        <AnswerRecorder
          label={`Talk as ${name}`}
          sendLabel="Leave it at the fire"
          maxMs={MAX_LINE_DURATION_MS}
          onSend={async ({ audio }) => {
            if (!audio) return;
            await leaveLineApi(chatId, audio);
            setTalking(false);
            setTake((n) => n + 1);
            onChanged();
          }}
          onCancel={() => setTalking(false)}
        />
      </div>
    );
  }

  const takeDown = async () => {
    setBusy(true);
    setError(null);
    try {
      await takeLineDownApi(chatId);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2.5">
      {left ? (
        <>
          <p>What {name} says there:</p>
          <audio key={take} controls preload="none" src={myLineUrl(chatId, take)} aria-label={`What ${name} says at the fire`} className="w-full" />
        </>
      ) : (
        <p>They can say something too, for whoever comes down the road next.</p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button disabled={busy} onClick={() => setTalking(true)}>
          {left ? "Say something else" : "Leave a line"}
        </Button>
        {left && (
          <Button look="quiet" disabled={busy} onClick={() => void takeDown()}>
            Delete it
          </Button>
        )}
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  );
}
