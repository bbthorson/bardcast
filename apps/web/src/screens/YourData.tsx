import { Button, Page, Sheet } from "@bardcast/app-kit";
import { on, voice } from "@bardcast/brand";
import type { ReactNode } from "react";
import { SrdCredit } from "../components/SrdCredit.js";
import { SUPPORT_EMAIL } from "../operator.js";
import { styles } from "../ui.js";

/**
 * The data-ownership page: what lives in the player's own AT Protocol account,
 * what belongs to the campaign, and who else touches it. The home page carries
 * a short version and links here.
 *
 * Keep this in step with docs/character-model.md (where each record lives) and
 * the consent copy in VoiceClone.tsx. Every line here is a promise; if the code
 * changes where something lives, this page changes in the same PR.
 */
export function YourData({ signedIn, onBack, onOpenLogin }: { signedIn: boolean; onBack: () => void; onOpenLogin?: () => void }) {
  return (
    <Page
      width="reading"
      back={onBack}
      eyebrow="your data"
      title="What's yours, and what's shared."
      lede="Bardcast is built on the AT Protocol, the open network behind Bluesky. Some of what you make here lives in your own account and goes wherever you go. Some of it belongs to the campaign you made it in. Here's the whole map."
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <Topic title="Signing in">
        <p style={para}>
          You sign in with your Bluesky or AT Protocol handle. Your password stays with your own provider; Bardcast never sees it. As you type your handle, your browser looks it up in Bluesky's public search to suggest accounts. There's no new account
          to make and nothing to forget. We remember your handle, and the people in your campaigns can see it.
        </p>
      </Topic>

      <Topic title="Yours, wherever you go">
        <Item name="Your characters">
          Every one you keep: name, concept, pronouns, and what drives them. Saved to your own AT Protocol account, so if you leave Bardcast, they leave with
          you. We keep a copy to play from. One you made before we did this stays with us until you say yes, under Your characters.
        </Item>
        <Item name="Their character sheets">
          Quirks and personality up front, the 5e numbers underneath, and every level they've earned. Also in your own account. Each change is saved as a
          new version, so the whole history is there. A campaign never edits them; it plays from its own copy.
        </Item>
        <Item name="How your character behaves">
          What Bardcast learns from your answers about how your character talks and acts. We keep it with your character rather than with any one campaign,
          so it follows you to every campaign.
        </Item>
        <p style={para}>
          One thing to know: what's in your AT Protocol account is public, like a Bluesky post. Anyone can look up your characters and their sheets. What
          happens in a campaign stays private.
        </p>
      </Topic>

      <Topic title="Shared with your campaign">
        <p style={para}>Each campaign has its own private space on the AT Protocol. It's for your DM and your party. Nobody else can see it.</p>
        <Item name="Your recordings">
          Every answer you record is stored by Antiphony, the audio service Bardcast is built on, in the campaign's space. They stay with the campaign.
          Your DM can hear them all. If you answer the first question before you sign in, it waits on your device, and is only sent if you do. For each question, they choose whether the rest of the party can hear the answers too, and we tell you which before
          you record.
        </Item>
        <Item name="What you tell your DM alone">
          Secrets you tell your DM, and your answers to questions they ask only you and hear alone, are kept in a separate space for just the two of you.
          Secrets don't change your character's traits. Your DM may put what you said into the story, and then your party will hear it.
        </Item>
        <Item name="Your seal">
          The wax mark by your name is the shape of your voice: how loud each moment of a short recording was. It holds none of your words, and can't be
          used to recognize you. It's made on your device, from your first answer to the whole party or from a recording you make for it, which we never
          receive. Your party and DM see it in every campaign, and you can press a new one whenever you like.
        </Item>
        <Item name="Your seat">
          When you join, the campaign plays from its own copy of your sheet, set to its starting level, so a veteran can join a party of beginners. Hit
          points rise and fall here and never touch your own sheet. Levels and gear earned here stay with the campaign until it ends, then you can bring them home.
        </Item>
        <Item name="The episodes">Every chapter is published to the campaign's space, for the party only. We remember the last one you played, so we can tell
          you about new ones.</Item>
      </Topic>

      <Topic title="Your voice">
        <Item name="Your character-building answers">
          What you say out loud while making a character. Stored by Antiphony in a private space only you can hear, not in your public account. Bardcast
          keeps them, and they're where your voice clone starts.
        </Item>
        <p style={para}>
          Bardcast only clones your voice if you say yes. When you do, we send your recordings to ElevenLabs, which builds the clone. We keep a reference to it,
          never a copy.
        </p>
        <Item name="Your voice profile">
          Whether you've agreed to a clone, and that reference. Bardcast keeps it, not your account, because anything there is public.
        </Item>
        <p style={para}>
          You can take it back whenever you like. We delete the clone at ElevenLabs and stop using your voice in new chapters. Chapters already told stay as
          they are, and your recordings stay where they are.
        </p>
      </Topic>

      <Topic title="Who else handles your data">
        <Item name="Antiphony">Stores the DM's questions and your recorded answers, and writes down what you said.</Item>
        <Item name="Anthropic">
          Its AI, Claude, writes with us. While you make a character it reads your answers, to ask the next question and write your card. For a chapter it
          reads your character and the answers your whole party can hear. It isn't sent what you tell your DM alone, unless your DM puts it in a note for the chapter.
        </Item>
        <Item name="ElevenLabs">Builds your voice clone, with your consent, and speaks your lines in it. It also reads out the narrator's questions and the rest of each chapter.</Item>
        <Item name="Cloudflare">Hosts Bardcast, and reads the transcripts of your answers to work out your character's traits.</Item>
        <Item name="Whoever runs Bardcast">
          When something breaks, we note what failed, when, and whose recording, chapter or page it was, so we can fix it. Never what you said. To ask
          about your data, or to have it deleted, write to{" "}
          <Button look="link" href={`mailto:${SUPPORT_EMAIL}`}>
            {SUPPORT_EMAIL}
          </Button>
          .
        </Item>
        <Item name="Your browser's alert service">
          If you turn on alerts, Apple, Google, Microsoft or Mozilla delivers them, depending on your browser. We encrypt them, so only your device can
          read what they say. Turning alerts off or signing out stops them.
        </Item>
      </Topic>

      </div>

      <SrdCredit style={{ marginTop: 40 }} />

      {!signedIn && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, marginTop: 40 }}>
          <h2 style={styles.h2}>Who will you play?</h2>
          <Button look="candle" onClick={onOpenLogin}>
            {voice.cta}
          </Button>
        </div>
      )}
    </Page>
  );
}

const para = { ...styles.muted, fontSize: 16 } as const;

/** One sheet of the map. */
function Topic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Sheet>
      <h2 style={{ ...styles.h2, paddingBottom: 10, borderBottom: `1px solid ${on.line}` }}>{title}</h2>
      {children}
    </Sheet>
  );
}

function Item({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <p style={{ fontWeight: 600, fontSize: 16, margin: 0 }}>{name}</p>
      <p style={{ ...para, marginTop: 4 }}>{children}</p>
    </div>
  );
}
