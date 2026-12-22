import { color, font, shape, voice } from "@bardcast/brand";
import { useEffect, type ReactNode } from "react";
import { SRD_ATTRIBUTION } from "@bardcast/srd/source";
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
export function YourData({ signedIn, onBack, onOpenLogin }: { signedIn: boolean; onBack: () => void; onOpenLogin: () => void }) {
  // Arriving from the home page's long scroll, start at the top.
  // Braces matter: scrollTo returns a Promise in newer browsers, and React would call it as the cleanup.
  useEffect(() => {
    void window.scrollTo(0, 0);
  }, []);

  return (
    <div style={{ ...styles.page, maxWidth: 640, paddingBottom: 96 }}>
      <button style={{ ...styles.back, marginLeft: -10 }} onClick={onBack}>
        ‹ Back
      </button>

      <header style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16 }}>
        <p style={styles.eyebrow}>your data</p>
        <h1 style={{ ...styles.h1, fontSize: "clamp(32px,6vw,44px)", lineHeight: 1.1, margin: 0 }}>What's yours, and what's shared.</h1>
        <p style={styles.lede}>
          Bardcast is built on the AT Protocol, the open network behind Bluesky. Some of what you make here lives in your own account and goes wherever you
          go. Some of it belongs to the campaign you made it in. Here's the whole map.
        </p>
      </header>

      <Section title="Signing in">
        <p style={para}>
          You sign in with your Bluesky or AT Protocol handle. Your password stays with your own provider; Bardcast never sees it. There's no new account
          to make and nothing to forget.
        </p>
      </Section>

      <Section title="Yours, wherever you go">
        <Item name="Your characters">
          Every one you make: name, concept, pronouns, and what drives them. Written to your own AT Protocol account, not ours. If you leave Bardcast, they
          leave with you.
        </Item>
        <Item name="Their character sheets">
          Quirks and personality up front, the 5e numbers underneath, and every level they've earned. Also in your own account. Each change is saved as a
          new version, so the whole history is there. A campaign never edits them; it plays from its own copy.
        </Item>
        <Item name="Your voice profile">
          Whether you've agreed to a voice clone, and a reference to it. Also in your own account.
        </Item>
        <Item name="How your character behaves">
          What Bardcast learns from your answers about how your character talks and acts. We keep it with your character rather than with any one campaign,
          so it follows you to every campaign.
        </Item>
        <p style={para}>
          One thing to know: what's in your AT Protocol account is public, like a Bluesky post. Anyone can look up your characters and their sheets. What
          happens in a campaign stays private.
        </p>
      </Section>

      <Section title="Shared with your campaign">
        <p style={para}>Each campaign has its own private space on the AT Protocol. It's for your DM and your party. Nobody else can see it.</p>
        <Item name="Your recordings">
          Every answer you record is stored by Antiphony, the audio service Bardcast is built on, in the campaign's space. They stay with the campaign.
          Your DM can hear them all. For each question, they choose whether the rest of the party can hear the answers too, and we tell you which before
          you record.
        </Item>
        <Item name="What you tell your DM alone">
          Secrets you tell your DM, and your answers to questions they ask only you and hear alone, are kept in a separate space for just the two of you.
          Secrets don't change your character's traits. Your DM may put what you said into the story, and then your party will hear it.
        </Item>
        <Item name="Your seal">
          The wax mark by your name is the shape of your voice: how loud each moment of a short recording was. It holds none of your words, and can't be
          used to recognise you. It's made on your device, from your first answer to the whole party or from a recording you make for it, which we never
          receive. Your party and DM see it in every campaign, and you can press a new one whenever you like.
        </Item>
        <Item name="Your seat">
          When you join, the campaign plays from its own copy of your sheet, set to its starting level, so a veteran can join a party of beginners. Hit
          points rise and fall here and never touch your own sheet. Levels and gear earned here stay with the campaign until it ends, then you can bring them home.
        </Item>
        <Item name="The episodes">Every chapter is published to the campaign's space, for the party only. We remember the last one you played, so we can tell
          you about new ones.</Item>
      </Section>

      <Section title="Your voice">
        <Item name="Your character-building answers">
          What you say out loud while making a character. Stored by Antiphony in a private space only you can hear, not in your public account. Bardcast
          keeps them, and they're where your voice clone starts.
        </Item>
        <p style={para}>
          Bardcast only clones your voice if you say yes. When you do, we send your recordings to ElevenLabs, which builds the clone. We keep a reference to it,
          never a copy.
        </p>
        <p style={para}>
          You can take it back whenever you like. We delete the clone at ElevenLabs and stop using your voice in new chapters. Chapters already told stay as
          they are, and your recordings stay where they are.
        </p>
      </Section>

      <Section title="Who else handles your data">
        {/* TODO(bardcast): add the story writer once NarrativeWriter has a real adapter. */}
        <Item name="Antiphony">Stores the DM's questions and your recorded answers.</Item>
        <Item name="ElevenLabs">Builds your voice clone, with your consent, and speaks your lines in it.</Item>
        <Item name="Cloudflare">Hosts Bardcast, and reads the transcripts of your answers to work out your character's traits.</Item>
        <Item name="Whoever runs Bardcast">
          When something breaks, we note what failed, when, and whose recording, chapter or page it was, so we can fix it. Never what you said.
        </Item>
        <Item name="Your browser's alert service">
          If you turn on alerts, Apple, Google, Microsoft or Mozilla delivers them, depending on your browser. We encrypt them, so only your device can
          read what they say. Turning alerts off or signing out stops them.
        </Item>
      </Section>

      <p style={{ ...styles.muted, fontSize: 13, marginTop: 56 }}>{SRD_ATTRIBUTION}</p>

      {!signedIn && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, marginTop: 48 }}>
          <p style={{ fontFamily: font.display, fontSize: 24, margin: 0 }}>Who will you play?</p>
          <button style={{ ...styles.candle, padding: "0 40px" }} onClick={onOpenLogin}>
            {voice.cta}
          </button>
        </div>
      )}
    </div>
  );
}

const para = { ...styles.muted, fontSize: 16, margin: 0 } as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ marginTop: 40, display: "flex", flexDirection: "column", gap: 14 }}>
      <h2 style={{ fontFamily: font.display, fontWeight: 400, fontSize: 24, margin: 0, paddingBottom: 10, borderBottom: `1px solid ${color.feltLine}` }}>{title}</h2>
      {children}
    </section>
  );
}

function Item({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div style={{ background: color.feltRaised, borderRadius: shape.radius.card, padding: "14px 16px" }}>
      <p style={{ fontWeight: 600, fontSize: 16, margin: 0, color: color.chalk }}>{name}</p>
      <p style={{ ...para, marginTop: 4 }}>{children}</p>
    </div>
  );
}
