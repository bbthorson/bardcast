import { Button, Field, Notice, Page, Sheet } from "@bardcast/app-kit";
import { useState } from "react";
import type { VoiceProfile } from "@bardcast/domain";
import { LoadFailed } from "../ui.js";

interface VoiceActions {
  profile: VoiceProfile | null;
  loading: boolean;
  loadFailed: boolean;
  reload: () => void;
  busy: boolean;
  error: string | null;
  notice: string | null;
  startClone: () => Promise<boolean>;
  trainIvc: () => Promise<boolean>;
  linkPvc: (sharingLink: string) => Promise<boolean>;
  revoke: () => Promise<boolean>;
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
        <div role="group" aria-label="How you play" className="flex rounded-well bg-ground p-1">
          {(["player", "dm"] as const).map((r) => (
            <Button
              key={r}
              look="bare"
              aria-pressed={role === r}
              onClick={() => setRole(r)}
              className={`min-h-9 rounded-chip px-2.5 py-1 text-note text-shadow-none ${role === r ? "bg-words text-ground" : "bg-transparent text-words"}`}
            >
              {r === "player" ? "I'm a player" : "I'm the DM"}
            </Button>
          ))}
        </div>
      }
      title="Your voice"
      lede="Your character can speak in your voice. It's up to you, and you can change your mind."
    >
      <div className="flex flex-col gap-4">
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
          <p className="type-muted">Loading…</p>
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
    body: "Every answer you record goes to Antiphony, the audio service Bardcast is built on. Answers at the table, and what your character says on the path, go in your campaign's private space: your DM and your party can hear them, nobody else can, and they stay with the campaign. What you say to your DM alone goes in one just for the two of you. Answers while you make a character go in a private space of your own: in your own account if it can keep them, with a copy at Antiphony, or else only at Antiphony. Either way they're kept whether or not you clone your voice.",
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
    body: "Revoke whenever you like. We delete the clone at ElevenLabs and stop using your voice in new chapters: your character speaks in a stock voice instead. Chapters already told stay as they are, and your recordings stay where they are.",
  },
];

/** Every term, spelled out. */
export function ConsentTerms() {
  return (
    <dl className="flex flex-col gap-3.5">
      {CONSENT_TERMS.map((t) => (
        <div key={t.title}>
          <dt className="text-button-small font-semibold">{t.title}</dt>
          <dd className="type-muted mt-0.5">{t.body}</dd>
        </div>
      ))}
    </dl>
  );
}

function ConsentGate({ busy, onConsent }: { busy: boolean; onConsent: () => void }) {
  return (
    <Sheet className="gap-3">
      <h2 className="type-h2">Before we clone your voice</h2>
      <p className="type-muted">Here is exactly what it takes.</p>
      <ConsentTerms />
      <Button look="next" className="self-start" disabled={busy} onClick={onConsent}>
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
    <Sheet className="gap-3">
      <h2 className="type-h2">Link your narrator voice</h2>
      <p className="type-muted">
        You narrate every chapter, so your voice gets the most airtime. A professional voice clone from ElevenLabs works best:
      </p>
      <ol className="type-muted flex list-decimal flex-col gap-1.5 pl-5">
        <li>Sign up for a Creator account at ElevenLabs.</li>
        <li>Upload at least 30 minutes of clear recordings.</li>
        <li>Verify your voice there.</li>
        <li>Turn on private sharing and copy the link.</li>
      </ol>
      <div className="flex flex-col gap-3">
        <Field label="ElevenLabs sharing link">
          {(control) => <input {...control} type="text" value={linkInput} onChange={(e) => setLinkInput(e.target.value)} placeholder="https://elevenlabs.io/app/share/..." disabled={busy} className="field" />}
        </Field>
        <div className="flex flex-wrap gap-3">
          <Button look="next" onClick={() => onLink(linkInput)} disabled={!linkInput.trim() || busy}>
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
    <Sheet className="gap-3">
      <h2 className="type-h2">Build your voice</h2>
      <p className="type-muted">
        Your consent is saved. If you recorded answers while making a character, we can build your voice from them now. If not, we'll build it from your first recorded answer in a campaign.
      </p>

      <div className="flex flex-wrap gap-3">
        <Button look="next" onClick={onTrainIvc} disabled={busy}>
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
        <div className="flex flex-col items-start gap-3 border-t border-t-on-line pt-4">
          <Field label="ElevenLabs sharing link" className="self-stretch">
            {(control) => <input {...control} type="text" value={linkInput} onChange={(e) => setLinkInput(e.target.value)} placeholder="https://elevenlabs.io/app/share/..." disabled={busy} className="field" />}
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
    <Sheet className="gap-3">
      <div className="flex items-center gap-2">
        <span className="size-2.5 rounded-full bg-on-good" />
        <h2 className="type-h2">Your voice is ready</h2>
      </div>
      <p className="type-muted">
        {status === "ivc"
          ? "New chapters can use it."
          : "Your ElevenLabs professional voice is linked. New chapters can use it."}
      </p>
      <p className="type-small">
        Reference: <span className="font-mono wrap-anywhere text-on">{modelRef}</span>
      </p>
      {confirming ? (
        <div role="group" aria-labelledby="revoke-question" className="flex flex-col gap-2.5 border-t border-t-on-line pt-4">
          <h3 id="revoke-question" className="type-h3">Delete your voice clone?</h3>
          <p className="type-muted">
            We'll delete the clone at ElevenLabs and stop using your voice in new chapters: your character speaks in a stock voice instead. Chapters already told keep it, and your recordings stay where
            they are.
          </p>
          <div className="flex flex-wrap gap-3">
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
        <div className="flex flex-wrap gap-3">
          <Button look="next" onClick={onDone} disabled={busy}>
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
