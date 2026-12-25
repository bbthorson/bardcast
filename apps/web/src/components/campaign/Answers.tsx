import { Button, HearAnswers, Notice, SealMark } from "@bardcast/app-kit";
import { type Seal } from "@bardcast/brand";
import type { PromptAnswer, PromptAnswers } from "@bardcast/domain";
import { useEffect, useState } from "react";
import { fetchSecrets, tellSecretApi } from "../../api.js";
import type { PartyMember } from "../../fixtures/gawain.js";
import { answerCount } from "../../tables.js";
import { InlineRecorder } from "./InlineRecorder.js";

/** Who has answered: a seal each, dim until they have, and the same in words. */
export function AnswerStatus({ answers, mine, seals, partyList }: { answers: PromptAnswers | undefined; mine: boolean; seals: Record<string, Seal>; partyList: PartyMember[] }) {
  const nameOf = (id: string) => partyList.find((p) => p.id === id)?.shortName ?? "a new player";
  const ids = answers ? [...answers.answered, ...answers.waiting] : [];
  if (ids.length === 0) return mine ? <p role="status" className="type-muted">Your answer is with your DM.</p> : null;
  const everyone = answers!.waiting.length === 0;
  return (
    <div role="status" className="flex flex-col gap-2">
      <div aria-hidden className="flex gap-1.5">
        {partyList
          .filter((p) => ids.includes(p.id) && seals[p.id])
          .map((p) => (
            <SealMark key={p.id} seal={seals[p.id]!} size={30} className={answers!.answered.includes(p.id) ? "opacity-100" : "opacity-30"} />
          ))}
      </div>
      <p className={`text-small ${everyone ? "text-on-good" : "text-on-dim"}`}>
        {mine && ids.length === 1 ? "Your DM takes it from here." : `${answerCount(answers!, nameOf)}${mine && everyone ? " Your DM takes it from here." : ""}`}
      </p>
    </div>
  );
}

/**
 * What a player tells the DM without being asked. It asks nothing of the DM: they
 * see it's there, and nothing happens if they leave it, so the player is told that
 * up front and never shown whether it was picked up.
 */
export function Secrets({ campaignId, isDm, partyList, telling, onTelling, version }: { campaignId: string; isDm: boolean; partyList: PartyMember[]; telling: boolean; onTelling: (on: boolean) => void; /** Goes up when there may be something new. */ version: number }) {
  const [told, setTold] = useState<PromptAnswer[]>([]);
  const [sentCount, setSentCount] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchSecrets(campaignId).then(
      (list) => {
        if (cancelled) return;
        setTold(list);
        setFailed(false);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [campaignId, sentCount, version]);

  const load = () => fetchSecrets(campaignId);
  const shell = "card mx-4 mt-6.5 flex flex-col items-start gap-3";

  if (isDm) {
    if (failed) return <p className="card type-muted mx-4 mt-6.5">We couldn't check whether anyone has told you a secret. Reload to try again.</p>;
    if (told.length === 0) return null;
    const names = [...new Set(told.map((t) => partyList.find((p) => p.id === t.characterId)?.shortName ?? "A new player"))];
    return (
      <section className={shell}>
        <h2 className="type-h2">Told only to you</h2>
        <p className="type-muted">
          {names.join(" and ")} told you {told.length === 1 ? "a secret" : "some secrets"}. Use {told.length === 1 ? "it" : "them"} or don't. To put one in the next chapter, open the DM console.
        </p>
        <HearAnswers label={told.length === 1 ? "Hear the secret" : `Hear ${told.length} secrets`} count={told.length} load={load} nameOf={(id) => partyList.find((p) => p.id === id)?.shortName} />
      </section>
    );
  }

  return (
    <section className={shell}>
      <h2 className="type-h2">Tell your DM a secret</h2>
      <p className="type-muted">
        Something your character knows, wants or did. Only your DM will hear this recording. They may work it into the story, where everyone will hear it, or leave it.
      </p>
      {sentCount > 0 && !telling && (
        <Notice tone="good">Your DM has your secret.</Notice>
      )}
      {telling ? (
        <div className="w-full">
          <InlineRecorder
            label="Record your secret"
            sendLabel="Send to your DM"
            submit={(audio) => tellSecretApi(campaignId, audio)}
            onCancel={() => onTelling(false)}
            onSent={() => {
              onTelling(false);
              setSentCount((n) => n + 1);
            }}
          />
        </div>
      ) : (
        <Button onClick={() => onTelling(true)}>
          {told.length > 0 || sentCount > 0 ? "Tell another secret" : "Tell a secret"}
        </Button>
      )}
      {told.length > 0 && !telling && <HearAnswers label={told.length === 1 ? "Hear your secret" : "Hear your secrets"} count={told.length} load={load} nameOf={(id) => partyList.find((p) => p.id === id)?.shortName} />}
    </section>
  );
}
