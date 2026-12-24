import { Button, Field, Notice, Page, Sheet } from "@bardcast/app-kit";
import { useState } from "react";
import { color, font, on, shape } from "@bardcast/brand";
import type { VoiceProfile } from "@bardcast/domain";
import { LoadFailed, styles } from "../ui.js";

interface VoiceActions {
  profile: VoiceProfile | null;
  loading: boolean;
  loadFailed: boolean;
  reload: () => void;
  busy: boolean;
  error: string | null;
  notice: string | null;
  startClone: () => Promise<void>;
  trainIvc: () => Promise<void>;
  linkPvc: (sharingLink: string) => Promise<void>;
  revoke: () => Promise<void>;
}

export function VoiceClone({
  profile,
  loading,
  loadFailed,
  reload,
  busy,
  error,
  notice,
  startClone,
  trainIvc,
  linkPvc,
  revoke,
  onBack,
}: VoiceActions & { onBack: () => void }) {
  const status = profile?.status ?? "unlinked";
  const [role, setRole] = useState<"player" | "dm">("player");

  return (
    <Page
      back={onBack}
      aside={
        <div role="group" aria-label="How you play" style={{ display: "flex", background: color.felt, padding: 4, borderRadius: shape.radius.well }}>
          {(["player", "dm"] as const).map((r) => (
            <Button
              key={r}
              look="bare"
              aria-pressed={role === r}
              onClick={() => setRole(r)}
              style={{ background: role === r ? color.chalk : "transparent", color: role === r ? color.felt : color.chalk, borderRadius: shape.radius.chip, fontSize: 13, minHeight: 36, padding: "4px 10px", textShadow: "none" }}
            >
              {r === "player" ? "I'm a player" : "I'm the DM"}
            </Button>
          ))}
        </div>
      }
      title="Your voice"
      lede="Your character can speak in your voice. It's up to you, and you can change your mind."
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {error && (
          <Notice tone="bad" sheet>
            {error}
          </Notice>
        )}
        {notice && (
          <Notice tone="good" sheet>
            {notice}
          </Notice>
        )}
        {loading ? (
          <p style={styles.muted}>Loading…</p>
        ) : loadFailed ? (
          <LoadFailed what="your voice settings" onRetry={reload} />
        ) : !profile?.consent ? (
          <ConsentGate busy={busy} onConsent={() => void startClone()} />
        ) : status === "unlinked" ? (
          role === "dm" ? (
            <DmOrientation busy={busy} onLink={(link) => void linkPvc(link)} onRevoke={() => void revoke()} />
          ) : (
            <PlayerOrientation
              busy={busy}
              onTrainIvc={() => void trainIvc()}
              onLink={(link) => void linkPvc(link)}
              onRevoke={() => void revoke()}
            />
          )
        ) : (
          <Ready
            status={status}
            modelRef={profile.modelRef || ""}
            busy={busy}
            onRevoke={() => void revoke()}
            onDone={onBack}
          />
        )}
      </div>
    </Page>
  );
}

/** What cloning takes, in plain words. Consent copy stays literal (docs/brand.md, "Don't show the machine"). */
const CONSENT_TERMS: { title: string; body: string }[] = [
  {
    title: "Your recordings",
    body: "Every answer you record is stored by Antiphony, the audio service Bardcast is built on. Answers at the table go in your campaign's private space: your DM and your party can hear them, nobody else can, and they stay with the campaign. Answers while you make a character go in a private space only you can hear. Either way they're kept whether or not you clone your voice.",
  },
  {
    title: "Your clone",
    body: "If you say yes, we send your recordings to ElevenLabs, which builds a voice clone from them. Bardcast keeps a reference to that clone, never a copy of it.",
  },
  {
    title: "Your episodes",
    body: "Chapters told in your voice are published to the campaign's space, for the party only.",
  },
  {
    title: "Taking it back",
    body: "Revoke whenever you like. We delete the clone at ElevenLabs and stop using your voice in new chapters. Chapters already told stay as they are, and your recordings stay where they are.",
  },
];

/** Every term, spelled out. */
export function ConsentTerms() {
  return (
    <dl style={{ margin: 0, display: "flex", flexDirection: "column", gap: 14 }}>
      {CONSENT_TERMS.map((t) => (
        <div key={t.title}>
          <dt style={{ fontWeight: 600, fontSize: 15 }}>{t.title}</dt>
          <dd style={{ ...styles.muted, marginTop: 2 }}>{t.body}</dd>
        </div>
      ))}
    </dl>
  );
}

function ConsentGate({ busy, onConsent }: { busy: boolean; onConsent: () => void }) {
  return (
    <Sheet style={{ gap: 12 }}>
      <h2 style={styles.h2}>Before we clone your voice</h2>
      <p style={styles.muted}>Here is exactly what it takes.</p>
      <ConsentTerms />
      <Button look="candle" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={onConsent}>
        {busy ? "Saving consent…" : "I consent — clone my voice"}
      </Button>
    </Sheet>
  );
}

function DmOrientation({
  busy,
  onLink,
  onRevoke,
}: {
  busy: boolean;
  onLink: (link: string) => void;
  onRevoke: () => void;
}) {
  const [linkInput, setLinkInput] = useState("");

  return (
    <Sheet style={{ gap: 12 }}>
      <h2 style={styles.h2}>Link your narrator voice</h2>
      <p style={styles.muted}>
        You narrate every chapter, so your voice gets the most airtime. A professional voice clone from ElevenLabs works best:
      </p>
      <ol style={{ ...styles.muted, listStyle: "decimal", paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6 }}>
        <li>Sign up for a Creator account at ElevenLabs.</li>
        <li>Upload at least 30 minutes of clear recordings.</li>
        <li>Verify your voice there.</li>
        <li>Turn on private sharing and copy the link.</li>
      </ol>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <Field label="ElevenLabs sharing link">
          {(control) => <input {...control} type="text" value={linkInput} onChange={(e) => setLinkInput(e.target.value)} placeholder="https://elevenlabs.io/app/share/..." disabled={busy} style={styles.input} />}
        </Field>
        <div style={styles.row}>
          <Button look="candle" onClick={() => onLink(linkInput)} disabled={!linkInput.trim() || busy}>
            {busy ? "Linking…" : "Link this voice"}
          </Button>
          <Button look="secondary" onClick={onRevoke} disabled={busy}>
            Revoke consent
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

function PlayerOrientation({
  busy,
  onTrainIvc,
  onLink,
  onRevoke,
}: {
  busy: boolean;
  onTrainIvc: () => void;
  onLink: (link: string) => void;
  onRevoke: () => void;
}) {
  const [showOverride, setShowOverride] = useState(false);
  const [linkInput, setLinkInput] = useState("");

  return (
    <Sheet style={{ gap: 12 }}>
      <h2 style={styles.h2}>Build your voice</h2>
      <p style={styles.muted}>
        Your consent is saved. If you recorded answers while making a character, we can build your voice from them now. If not, we'll build it from your first recorded answer in a campaign.
      </p>

      <div style={styles.row}>
        <Button look="candle" onClick={onTrainIvc} disabled={busy}>
          {busy ? "Building…" : "Build my voice"}
        </Button>
        <Button look="secondary" onClick={() => setShowOverride(!showOverride)} disabled={busy}>
          Use an ElevenLabs voice
        </Button>
        <Button look="quiet" onClick={onRevoke} disabled={busy}>
          Revoke consent
        </Button>
      </div>

      {showOverride && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, borderTop: `1px solid ${on.line}`, paddingTop: 16 }}>
          <Field label="ElevenLabs sharing link" style={{ alignSelf: "stretch" }}>
            {(control) => <input {...control} type="text" value={linkInput} onChange={(e) => setLinkInput(e.target.value)} placeholder="https://elevenlabs.io/app/share/..." disabled={busy} style={styles.input} />}
          </Field>
          <Button onClick={() => onLink(linkInput)} disabled={!linkInput.trim() || busy}>
            {busy ? "Linking…" : "Link this voice"}
          </Button>
        </div>
      )}
    </Sheet>
  );
}

function Ready({
  status,
  modelRef,
  busy,
  onRevoke,
  onDone,
}: {
  status: "ivc" | "pvc";
  modelRef: string;
  busy: boolean;
  onRevoke: () => void;
  onDone: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <Sheet style={{ gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <span style={{ width: 10, height: 10, borderRadius: 999, background: on.good }} />
        <h2 style={styles.h2}>Your voice is ready</h2>
      </div>
      <p style={styles.muted}>
        {status === "ivc"
          ? "New chapters can use it."
          : "Your ElevenLabs professional voice is linked. New chapters can use it."}
      </p>
      <p style={styles.small}>
        Reference: <span style={{ fontFamily: font.mono, color: on.text, overflowWrap: "anywhere" }}>{modelRef}</span>
      </p>
      {confirming ? (
        <div role="group" aria-labelledby="revoke-question" style={{ borderTop: `1px solid ${on.line}`, paddingTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          <h3 id="revoke-question" style={styles.h3}>Delete your voice clone?</h3>
          <p style={styles.muted}>
            We'll delete the clone at ElevenLabs and stop using your voice in new chapters. Chapters already told keep it, and your recordings stay where
            they are.
          </p>
          <div style={styles.row}>
            {/* The safe choice takes focus, so a second tap or Enter doesn't delete anything. */}
            <Button autoFocus onClick={() => setConfirming(false)} disabled={busy}>
              Keep my voice
            </Button>
            <Button look="danger" onClick={onRevoke} disabled={busy}>
              {busy ? "Deleting…" : "Delete it"}
            </Button>
          </div>
        </div>
      ) : (
        <div style={styles.row}>
          <Button look="candle" onClick={onDone} disabled={busy}>
            Done
          </Button>
          <Button look="danger" onClick={() => setConfirming(true)} disabled={busy}>
            Revoke consent
          </Button>
        </div>
      )}
    </Sheet>
  );
}
