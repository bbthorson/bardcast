import { Button, Page, Sheet } from "@bardcast/app-kit";
import { voice } from "@bardcast/brand";
import type { ReactNode } from "react";
import { SrdCredit } from "../components/SrdCredit.js";
import { SUPPORT_EMAIL } from "../operator.js";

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
      <div className="flex flex-col gap-6">
      <Topic title="Signing in">
        <p className={para}>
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
          What Bardcast learns from your answers about how your character talks and acts, including lines you said, word for word. We keep it in our own
          database, not your account, and it follows your character to every campaign. Your party and DM can see those lines there, except the ones you
          only told a DM.
        </Item>
        <Item name="A copy for rpg.actor">
          Only if you press Sync to rpg.actor on a character. It puts who they are and their stats in your own account, where rpg.actor and other games
          can read them. It holds one character at a time, and only changes when you press it again.
        </Item>
        <p className={para}>
          One thing to know: your characters and their sheets are public there, like a Bluesky post. Anyone can look them up. What happens in a campaign
          stays private.
        </p>
      </Topic>

      <Topic title="Shared with your campaign">
        <p className={para}>
          Each campaign has its own private space, in your DM's account if it can have one. Bardcast decides who's let in: only your DM and Bardcast itself. Your
          party hears things through Bardcast. What's between you and your DM goes in another one, just for the two of you.
        </p>
        <Item name="Your recordings">
          If you've let us, and your account can do it, every answer you record is saved in your own account, as part of one of those spaces. It isn't
          public, but your provider can read it, and so can your DM and any app they let in. Antiphony, the audio service Bardcast is built on, keeps a private
          working copy, to write down what you said and play it. Delete one from your account, and it goes from the campaign within a few hours.
        </Item>
        <Item name="If your account can't keep them">
          Or your DM's can't have the space: then Antiphony stores your answers for you, in private spaces of its own, and they stay with the campaign.
        </Item>
        <Item name="Who hears them">
          Your DM can hear them all. If you answer the first question before you sign in, it waits on your device, and is only sent if you do. For each question, they choose whether the rest of the party can hear the answers too, and we tell you which before
          you record.
        </Item>
        <Item name="What you tell your DM alone">
          Secrets you tell your DM, and your answers to questions only they hear, are kept apart from the rest, in a space only you, your DM and Bardcast can open. Your party can't hear them.
          Secrets don't change your character's traits. Your DM may put what you said into the story, and then your party will hear it.
        </Item>
        <Item name="What you say on your group's road">
          When your group has no campaign running, your characters talk on its road. Everyone in the group hears that. Antiphony stores it, in a private space of the group's own, and it isn't in
          your account. It can shape how your character talks, but it goes in no campaign and no chapter. Leave the group and it's deleted.
        </Item>
        <Item name="If you leave a campaign">
          Or your DM takes you out: nobody there can hear what you said any more, and Antiphony's copies are deleted, usually within a day. What's in your own
          account stays there, unless you ask us to delete it as you leave. Anything your account couldn't keep is deleted for good. Chapters
          already told stay, and new ones don't use your answers or your voice.
        </Item>
        <Item name="If your DM deletes a campaign">
          Nobody can open it from then on. Your DM has a week to bring it back, and until then you can download its chapters from your list of campaigns. After that it's deleted
          for good. Your character is still yours. What you saved in your own account stays there, unless you ask us to delete it during that week.
        </Item>
        <Item name="Your character, on an invite">
          Only if you say yes. Then anyone with an invite link to your group can see your character's name and how they look, without signing in. If you leave a line there, they can hear it. Antiphony keeps that recording for us, it isn't used for anything else, and it's deleted when you take it down. Everyone who opens one sees the
          group's name and the handle of whoever sent it. You can change your answer on the group's page, and it's gone when you leave.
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
        <Item name="The episodes">Bardcast and Antiphony keep every chapter, for the party only. We remember the last one you played, so we can tell
          you about new ones.</Item>
      </Topic>

      <Topic title="Your voice">
        <Item name="Your character-building answers">
          What you say out loud while making a character. If you've let us, and your account can do it, they're saved in a private space in your own
          account. It isn't public, but your provider can read it, and so can any app you let in. Antiphony keeps a private working copy, to write down
          what you said and to play it back to build your voice.
        </Item>
        <Item name="If your account can't keep them">
          Then Antiphony stores them for you, in a private space only you can hear. That's also where they are if you recorded them before we could use
          your account. Either way, what you said is written down in our own database, and they're where your voice clone starts.
        </Item>
        <Item name="Deleting them">
          Throw away a character you haven't finished, and we delete its recordings from your account and from Antiphony. If you delete one from your
          account yourself, Antiphony's copy goes within a few hours, as long as you're still signed in here. For any others, write to us.
        </Item>
        <p className={para}>
          Bardcast only clones your voice if you say yes. When you do, we send your recordings to ElevenLabs, which builds the clone. We keep a reference to it,
          never a copy.
        </p>
        <Item name="Your voice profile">
          Whether you've agreed to a clone, and that reference. Bardcast keeps it, not your account.
        </Item>
        <p className={para}>
          You can take it back whenever you like. We delete the clone at ElevenLabs and stop using your voice in new chapters. Chapters already told stay as
          they are, and your recordings stay where they are.
        </p>
      </Topic>

      <Topic title="Who else handles your data">
        <Item name="Antiphony">Stores the DM's questions and your recorded answers, or a copy of the ones in your account, and writes down what you said.</Item>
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

      <SrdCredit className="mt-10" />

      {!signedIn && (
        <div className="mt-10 flex flex-col items-start gap-3">
          <h2 className="type-h2">Who will you play?</h2>
          <Button look="next" onClick={onOpenLogin}>
            {voice.cta}
          </Button>
        </div>
      )}
    </Page>
  );
}

const para = "type-muted text-plain";

/** One sheet of the map. */
function Topic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Sheet>
      <h2 className="type-h2 border-b border-b-on-line pb-2.5">{title}</h2>
      {children}
    </Sheet>
  );
}

function Item({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-plain font-semibold">{name}</p>
      <p className={`mt-1 ${para}`}>{children}</p>
    </div>
  );
}
