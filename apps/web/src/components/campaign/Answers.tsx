import { HearAnswers, SealMark } from "@bardcast/app-kit";
import { on, type Seal } from "@bardcast/brand";
import type { PromptAnswer, PromptAnswers } from "@bardcast/domain";
import { useEffect, useState } from "react";
import { fetchSecrets, tellSecretApi } from "../../api.js";
import type { PartyMember } from "../../fixtures/gawain.js";
import { answerCount } from "../../tables.js";
import { styles } from "../../ui.js";
import { InlineRecorder } from "./InlineRecorder.js";

/** Who has answered: a seal each, dim until they have, and the same in words. */
export function AnswerStatus({ answers, mine, seals, partyList }: { answers: PromptAnswers | undefined; mine: boolean; seals: Record<string, Seal>; partyList: PartyMember[] }) {
  const nameOf = (id: string) => partyList.find((p) => p.id === id)?.shortName ?? "a new player";
  const ids = answers ? [...answers.answered, ...answers.waiting] : [];
  if (ids.length === 0) return mine ? <p role="status" style={{ ...styles.muted, margin: 0 }}>Your answer is with your DM.</p> : null;
  const everyone = answers!.waiting.length === 0;
  return (
    <div role="status" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div aria-hidden style={{ display: "flex", gap: 6 }}>
        {partyList
          .filter((p) => ids.includes(p.id) && seals[p.id])
          .map((p) => (
            <SealMark key={p.id} seal={seals[p.id]!} size={30} style={{ opacity: answers!.answered.includes(p.id) ? 1 : 0.3 }} />
          ))}
      </div>
      <p style={{ fontSize: 14, lineHeight: 1.45, margin: 0, color: everyone ? on.good : on.dim }}>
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
export function Secrets({ campaignId, isDm, partyList, telling, onTelling }: { campaignId: string; isDm: boolean; partyList: PartyMember[]; telling: boolean; onTelling: (on: boolean) => void }) {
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
  }, [campaignId, sentCount]);

  const load = () => fetchSecrets(campaignId);
  const shell = { ...styles.card, margin: "26px 16px 0", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 } as const;

  if (isDm) {
    if (failed) return <p style={{ ...styles.card, ...styles.muted, margin: "26px 16px 0" }}>We couldn't check whether anyone has told you a secret. Reload to try again.</p>;
    if (told.length === 0) return null;
    const names = [...new Set(told.map((t) => partyList.find((p) => p.id === t.characterId)?.shortName ?? "A new player"))];
    return (
      <section style={shell}>
        <h2 style={{ ...styles.h2, margin: 0 }}>Told only to you</h2>
        <p style={{ ...styles.muted, margin: 0 }}>
          {names.join(" and ")} told you {told.length === 1 ? "a secret" : "some secrets"}. Use {told.length === 1 ? "it" : "them"} or don't. To put one in the next chapter, open the DM console.
        </p>
        <HearAnswers label={told.length === 1 ? "Hear the secret" : `Hear ${told.length} secrets`} load={load} nameOf={(id) => partyList.find((p) => p.id === id)?.shortName} buttonStyle={styles.compact} />
      </section>
    );
  }

  return (
    <section style={shell}>
      <h2 style={{ ...styles.h2, margin: 0 }}>Tell your DM a secret</h2>
      <p style={{ ...styles.muted, margin: 0 }}>
        Something your character knows, wants or did. Only your DM will hear this recording. They may work it into the story, where everyone will hear it, or leave it.
      </p>
      {sentCount > 0 && !telling && (
        <p role="status" style={{ fontSize: 14, margin: 0, color: on.good }}>
          Your DM has your secret.
        </p>
      )}
      {telling ? (
        <div style={{ width: "100%" }}>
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
        <button style={styles.compact} onClick={() => onTelling(true)}>
          {told.length > 0 || sentCount > 0 ? "Tell another secret" : "Tell a secret"}
        </button>
      )}
      {told.length > 0 && !telling && <HearAnswers label={told.length === 1 ? "Hear your secret" : "Hear your secrets"} load={load} nameOf={(id) => partyList.find((p) => p.id === id)?.shortName} buttonStyle={styles.compact} />}
    </section>
  );
}
