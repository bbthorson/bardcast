import { Button, Notice, Sheet } from "@bardcast/app-kit";
import type { CharacterReadiness, PartyReadiness } from "@bardcast/domain";
import { ConsentTerms } from "../../screens/VoiceClone.js";
import { Dot } from "../../ui.js";
import type { useVoiceClone } from "../../voice.js";

const allButVoice = (r: CharacterReadiness) => r.sheet.ready && r.behavior.ready;

/** Voices are all an episode is waiting for, and theirs is one of them. Until then there's nothing to clone one for. */
export function voiceWanted(readiness: PartyReadiness | null, characterId: string | undefined): boolean {
  const mine = characterId ? readiness?.perCharacter[characterId] : undefined;
  return Boolean(mine && !mine.voice.ready && Object.values(readiness!.perCharacter).every(allButVoice));
}

/**
 * Asked in the chat when the next thing is an episode, and not before: until then
 * what they say is only recordings. Consent is literal (docs/brand.md): what
 * happens to a recording is in plain words, and nothing is cloned without a yes.
 */
export function AskForVoice({ name, voice }: { name: string; voice: ReturnType<typeof useVoiceClone> }) {
  const { profile, loading, loadFailed, busy, error } = voice;
  // A no is an answer, and so is taking a voice back: neither is asked again. They can change their mind under You.
  if (loading || loadFailed || (profile && !profile.consent) || (profile && profile.status !== "unlinked")) return null;

  if (profile) {
    return (
      <Sheet>
        <p role="status" className="type-muted flex items-center gap-2.5">
          <Dot tone="currentColor" />
          {busy ? "Building your voice from what you've said." : error ? "We couldn't build your voice." : "We need to hear more of you. The next answer you record finishes your voice."}
        </p>
        {error && !busy && (
          <Button className="self-start" onClick={() => void voice.trainIvc()}>
            Try again
          </Button>
        )}
      </Sheet>
    );
  }
  return (
    <Sheet>
      <h2 className="type-h2">Should {name} sound like you?</h2>
      <p className="type-muted">
        There's enough for an episode, and {name} can speak in your voice in it. If you say yes, we send answers you've recorded to ElevenLabs, which builds a voice
        clone from them. They can include ones only your DM heard. You can delete it whenever you like. If you say no, {name} speaks in
        a stock voice, and you can change your mind under You. The episode waits until everyone's answered.
      </p>
      <details>
        <summary className="type-muted cursor-pointer">Exactly what it takes</summary>
        <div className="mt-3">
          <ConsentTerms />
        </div>
      </details>
      <div className="flex flex-wrap gap-3">
        <Button disabled={busy} onClick={() => void voice.startClone().then((saved) => saved && voice.trainIvc())}>
          {busy ? "Saving…" : "Yes, clone my voice"}
        </Button>
        <Button look="quiet" disabled={busy} onClick={() => void voice.sayNo()}>
          No, use a stock voice
        </Button>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
    </Sheet>
  );
}
