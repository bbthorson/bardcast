# Building a character

**Status: decided 2026-10-07; session zero revised 2026-10-28.** The record model and the SRD data are built; character creation
isn't yet (see [Build order](#build-order)). Revises the split in
[`character-model.md`](character-model.md): the character sheet moves from the campaign's space into
the player's own repo, and a campaign holds a **seat** that branches from it.

## What we decided

1. **Characters are made outside a campaign.** A player builds a character first, then joins a
   campaign with it. A DM can offer guidance (setting, starting level, a few suggested concepts), but
   the character isn't the campaign's.
2. **Creation is driven by voice.** The player builds the character by answering questions out
   loud, so creation also starts their voice profile.
3. **The sheet is 5e underneath and story on top.** The SRD 5.2 sheet is the backbone and can always
   be surfaced. A player sees a narrative card first: who the character is, their quirks, what
   drives them, and a line in their voice.
4. **Players own every sheet.** A player keeps all their characters' sheets and brings one into a
   campaign. The campaign resets it to the level the campaign starts at.
5. **A player can have several characters.** Your characters (at the bar in The Lantern) lists them, the way the
   menu on the left lists campaigns.
6. **Progress comes home.** What a character earns at a table can be carried back to the player's
   own sheet once their seat closes (decision 9). The table's state is kept either way.
7. **The Bardcast narrator asks the session-zero questions.** It's one stock narrator voice, not the
   DM's and not the player's.
8. **Clef may suggest ability scores during creation; the player places them.** This replaces "ability
   scores are never inferred" with "never set without the player": nothing guesses a player's numbers
   silently.
9. **What happens at the table stays at the table until it's over.** Hit points go up and down in the
   campaign and never touch the player's sheet. Levels, weapon and armor upgrades, and anything found
   stay with the campaign until the seat closes (the campaign ends or the character leaves). Then
   levels and gear can come home; hit points and conditions never do.
10. **Actions are an append-only log.** Each mechanical event is its own immutable record in the
    campaign's space, posted when its chapter is finished. A seat's state is derived from the log.
11. **A campaign sets a gear policy.** "Starting gear only" (the default) hands everyone the table's
    starting kit; "bring your gear" lets them carry their own equipment in.
12. **SRD 5.2** (the 2024 rules), not 5.1.
13. **Session zero is a conversation, one attribute at a time** (decided 2026-10-28). The narrator
    keeps asking about an attribute until the player's answers settle it, or the player picks.
    Every follow-up is written and voiced for that player. There's no fixed script. See
    [Session zero](#session-zero-out-loud).
14. **Creation takes as long as the player takes.** They can answer in one sitting or across days, and
    a half-finished character waits in Your characters.

## The record model

Before this, `character.sheet` lived in the campaign's space, so a sheet couldn't exist apart
from a campaign. We already had a campaign lexicon (`campaign.campaign`). What was missing was a
record that joins a player-owned sheet to a campaign: the **seat**.

| Record | Where it lives | Key | Change |
|---|---|---|---|
| `character.profile` | Player's repo | `tid` (was `self`) | A player can have more than one character. |
| `character.sheet` | Player's repo (was the campaign's space) | `tid`, one record per version | One version of the player's sheet: the 5e backbone, the narrative layer, an advancement log, and `prev`. Never edited. |
| Voice profile | Bardcast's database, never a record (see below) | player DID | Unchanged. One voice per player, used by all their characters. |
| `campaign.campaign` | Campaign's space | `tid` | Gains `startingLevel`, `characterGuidance` and `gearPolicy`. |
| **`campaign.seat`** (new) | Campaign's space | player DID | A character at this table: a StrongRef to the sheet version brought in, a snapshot of it reset to the table's level, the levels and state earned here, and reply-inferred traits. Replaces the old campaign-scoped sheet. |
| **`campaign.action`** (new) | Campaign's space | `tid` | One mechanical event: who acted, the roll, and its effects on seats (hit points, conditions, items). Append-only. |
| `character.stateEvent`, `campaign.chapter` | Campaign's space | `tid` | Unchanged. Story beats stay stateEvents; mechanics are actions. |

The seat is the campaign-scoped part that `character-model.md` needed (25 AC at one table, 14 at
another). The sheet becomes the part that travels.

### Versions, not edits

*Decided 2026-10-07.* A sheet record is never edited. Every change is a new record whose `prev`
(a StrongRef) points at the version it replaces, the way a Bluesky reply points at its parent. The
character's profile carries a `sheet` StrongRef to the current version; it's the one field that moves.

```
v1 (level 1) ← v2 (level 2) ← v3 (level 3) ← v4 (level 4, brought home from Thornwood)
                                  ↖ v4′ (level 4, levelled at home), superseded
```

- **History is walkable** by following `prev` from the current version (`sheetHistory`).
- **Nothing is lost.** A superseded version stays in the repo; choosing one history over another
  makes a new version, it doesn't delete the other.
- **Concurrent writes can't silently fork.** A new version must name the current one as its `prev`,
  or it's refused (`StaleSheetError`): re-read, then try again.
- **Refs are real.** Each version's rkey is a TID and its CID is the record's dag-cbor CID (with
  `$type`), computed when it's written to the `Store`, so a seat's StrongRef stays valid when the
  record is published to the player's repo.

Why not edit one record and look up old versions by CID? AT Protocol repos don't keep history: the
current repo format dropped the link from each commit to the one before, and a PDS needn't keep a
record's old blocks (Bluesky's doesn't). Bluesky threads look like history only because each reply
is its own record.

**Sheets are public.** Records in a player's repo can be read by anyone, like Bluesky posts. So a
character's sheet, and every earlier version of it, is visible to the world. Only the campaign's
space is private. `/your-data` says so.

### A seat is a branch

A seat holds:

- **where it branched from:** a StrongRef to the exact sheet version the player brought, and the
  table's `startingLevel`;
- **a snapshot of that version, reset to the table's level** (`brought`). The version lives in the
  player's repo, and players can delete their own records; a campaign, and the episodes built on a
  character, mustn't break because someone tidied up. The StrongRef proves provenance; the
  snapshot keeps the table playable;
- **what the table added:** its own advancement entries (the levels earned here);
- **what they sat down with:** `startingItems`, the table's starting kit or their own equipment,
  per the campaign's gear policy;
- **the table's running state:** hit points, conditions and items, as a snapshot derived from
  `startingItems` and the action log (below). It's refreshed whenever a chapter's actions are
  committed, and can be rebuilt from the log at any time;
- **when it closed** (`closedAt`): the campaign ended or the character left.

The sheet in play is `brought + table advancements`, and the character in play adds the running
state. Two concurrent campaigns are two branches off the same character, each with its own history.

### Actions

A chapter is written as beats, and the beats contain actions: an attack, a check, damage, a rest, a
sword re-edged by the smith. Each one becomes a `campaign.action` record:

- **who acted** (a character, or an NPC by name), **what kind** of action, a one-line label, and
  **the roll** that decided it;
- **its effects** on characters at the table: hit points up or down (kept between 0 and the
  maximum), a full restore, conditions added or removed, items gained, lost or changed (an upgrade,
  equipping).

The log is append-only, like sheet versions: an action is never edited. A seat's state is what you
get by replaying the log from the seat's starting items at full health (`applyActions`), so a DM can
always see *why* Gawain is at 3 hit points.

**Posted when the chapter is finished, not while it's drafted.** The story engine can backtrack out
of a branch (a PC death, `story-engine.md` §4). Actions are held with the draft and committed
together once the chapter is ready (`commitChapterActions`), so a discarded branch never reaches
the log. A chapter is validated whole before any of it is written.

The chapter's `rollLog` is kept for now, for reproducing a generation run; once the engine writes
actions, the rolls that mattered live on the actions.

### Bringing progress home

Progress comes home only from a **closed** seat (`closeSeat`), so levels and gear stay with the
campaign until it ends or the character leaves. Then `bringProgressHome` compares the table's
history with the current version:

- **The current version hasn't moved since the branch:** a new version with the table's levels,
  `prev` pointing at the current one. It's a fast-forward. The version doesn't say which campaign the
  levels came from, because sheets are public in the player's account.
- **It has moved** (they levelled at another table, or at home): the two histories disagree about the
  same levels. The player picks which one the character keeps ("the Saltmarsh Gawain or the
  Thornwood Gawain"). Choosing the table's makes a new version; choosing their own writes nothing.
- **The table is behind their sheet:** no levels to bring.

**Gear comes home either way.** What they didn't bring stays as it was. What they carried out
comes home, except the table's plain starting kit: a starting longsword the smith made +1 comes
home, an untouched one doesn't. Something they brought and lost at the table stays lost. Hit points
and conditions never come home.

The seat is never deleted or rewritten by bringing progress home. Campaign state is kept.

### Who writes where

- **The player's repo** (profile, sheet) is written only while the player is present: creating a
  character, editing it, bringing progress home. Bardcast writes with the player's OAuth session and
  needs no long-lived access to their account.
- **The campaign's space** (seats, state events, chapters) is written by Bardcast under its own
  authority as play happens, including in the background during chapter generation. No player token
  is involved.

### Resetting to a level

A sheet can't be "set to level 3" by editing numbers. A level-8 sheet has ability-score increases and
features from levels 4–8 that must come off. So the sheet stores **level-1 choices plus an
advancement log** (one entry per level: hit points, the ability-score increase or feat, new
features). Joining a campaign replays the log up to `startingLevel`. This is a pure, deterministic
function in `@bardcast/domain` (`sheetAtLevel(sheet, level)`), tested like `resolution.ts`.

A table that starts *above* the sheet's level needs advancements the player hasn't chosen yet.
The join flow asks for them, and the DM can suggest picks.

## The experience

**Entry points.** Your characters lists them, with "Make a character" at the end.
And from an invite: "Bring a character" lists the player's characters and offers "Make a new one".
If the campaign has guidance, it shows in the DM's hand (Kalam).

### Session zero, out loud

*Decided 2026-10-28; replaces "five to seven questions".* The Bardcast narrator talks with the
player, one voice prompt at a time, and the player answers out loud (with a text fallback). It isn't
a questionnaire. The narrator stays on an attribute, following up on what the player said, until
that attribute is settled.

```
Narrator:  "What would make you draw steel?"
Player:    "If someone hurt the kids at the orphanage, I'd... I don't know, I'd find them."
  Clef →   class: ranger .38, paladin .34, rogue .17 …   not settled
Narrator:  "You find them asleep by their fire. What do you do?"
Player:    "Wake them up. Make them say what they did, out loud, in front of everyone."
  Clef →   paladin .71, ranger .14 …                     settled: paladin
```

**Each turn:**

1. The reply is recorded into the player's space and transcribed.
2. Clef (the `DecisionModel`) reads **the whole conversation so far**, not just the latest reply,
   and gives probabilities for every attribute that's still open. One answer can settle several:
   "I'm a dwarf, obviously" settles species while we're asking about class.
3. Bardcast picks what to ask next, and the top two candidates to ask about. It stays on the
   current attribute until that's settled or the player picks. Then it moves to the
   **least-settled** of species, class and background. Once those are settled, it moves to the
   personality axis **closest to settling**: only `MIN_PERSONALITY_TRAITS` (3) are needed, and the
   rest stay unasked unless the answers settle them anyway. This choice is code (`nextStep` in
   `packages/domain/src/creation.ts`), from Clef's numbers, so nothing else decides where the
   character goes.
4. The `NarrativeWriter` writes one question, in the narrator's voice, that would tell those two
   candidates apart, and picks up the player's own details ("the orphanage"). It only phrases the
   question; it doesn't choose the topic, and it never sets an attribute. It asks what they'd do in a
   moment of the story. It never asks why they are how they are, tells them what an answer meant, or
   offers the two to choose from, so nobody feels quizzed.
5. The `AudioRenderer` voices it in the stock narrator voice, and it's posted as the next prompt in
   the player's space.

**Settled** means the top option has at least `SETTLE_AT` probability and leads the runner-up by at
least `SETTLE_MARGIN` (to be tuned against real answers; start at 0.65 and 0.3). A settled attribute
is shown to the player as settled, not hidden. The reveal card is where they change it ("not
quite").

**The player picks when the answers don't settle it.** After `MAX_TURNS` replies on one attribute
(start at 3), the narrator names the top two ("Sounds like a paladin, or maybe a ranger. Which is
it?"), and the player picks out loud or with a tap. So Clef settles only what the player's own words
clearly say, and the player chooses everything else. Nothing is set without the player.

**What gets settled, and how:**

| Attribute | How |
|---|---|
| Species, class, background | Clef, over the SRD 5.2 options in `@bardcast/srd` |
| Personality traits | Clef, over the closed vocabulary in `traits.ts`. Several get settled, not just one |
| Name | Asked straight out, right after the opener, so later questions can use it. The player confirms or corrects what was heard. Never inferred |
| Concept, drives, quirks, the quote | Not settled one at a time. The `NarrativeWriter` writes them for the reveal card from the whole conversation; the quote is the player's own words |
| Ability scores | Not asked about. After the rest is settled, Clef rates how much the character leans on each ability, and the standard array is suggested in that order. The player places the scores and picks their background's +2/+1 or +1/+1/+1 (decision 8) |

**The opener.** The first prompt is a big question, "Who are you when nobody's watching?", read
against every attribute like any other reply. Someone who played the chapter on the home page may have
been asked Mara's question instead (`OPENERS`). It's a strong place to start, not a fixed step; the
opener can change without changing the flow.

**Pacing.** Creation takes as long as the player takes (decision 14). A reply might come a minute
after the prompt or a week after, so a turn can wait on transcription, Clef, the writer and the
voice render without anyone noticing. The conversation is saved after every turn, and Your characters
shows a half-made character with "Pick up where you left off."

A spoken answer goes to Antiphony as a reply, and Antiphony transcribes it. If the transcript
isn't ready yet, the turn waits. `advanceCreation` picks it up later and carries on. It's also how
a failed step (the writer, the voice render, Antiphony) is retried, since every step saves first.
Each step is saved as it's done, and the player's screen shows it: their words, then the next question to
read (`asking`), then the same question as a turn with its voice. They can answer as soon as they can read it.
Antiphony says when the words are ready, so nothing waits for the app to ask, and it carries on with the app
closed (`docs/hosting.md`, "Antiphony's news").

A typed answer skips transcription. Antiphony transcribes only the posts it's asked to, so every reply
Bardcast posts asks for it (`processing: { transcribe: true }`), and `advanceCreation` asks late for a
recording that never did. If Antiphony can't make out a recording, the turn's reply is marked `unheard`
and the player answers the same question again. They can also answer over a recording that's slow to
come back, until its words arrive.

**Where the conversation lives.** Today Antiphony has prompts and replies to prompts, not replies to
replies. So each narrator turn is a **new prompt** in the player's own space (`creationSpace`), and Bardcast's `Store`
keeps the conversation: each turn's prompt, the reply it follows, the attribute it was working on
and Clef's read after it. If Antiphony adds replies to replies, the conversation can move there and
the `Store` becomes an index of it; the flow doesn't change. See [Still open](#still-open).

**Why not a script, or a bank of written questions?** A follow-up has to tell apart the two
candidates *this* player is between, in terms of what *they* said, so it can't be written ahead.
Because creation has no time limit (decision 14), writing and voicing each question as it's needed
is fine. Pinakes (which checks our campaign lore) has nothing that writes or voices questions; at
most it could later give the writer a summary of a campaign's setting when a character is made
from an invite.

**The reveal.** Two pages of vellum at the tavern door, because that's the last place anything can
change (sheet versions are immutable). The first is who they are: a one-line concept, three quirks,
drives, and a quote pulled from their answers. Every line has "not quite", which re-asks for that
line only. The second is their character sheet: level 1, ability scores, and the hit points, armor
class, attacks, gear and features that follow from them, which update as the player moves a score.
Once they're inside, the same sheet (`components/SheetNumbers.tsx`) stays in the tavern to read, and
Your characters opens it.

**Ability scores.** These come from the standard array. Clef *suggests* where each score goes, based
on the answers, and the player confirms or swaps them. Nothing is set without the player
(decision 8).

**Pressing the seal.** The answers are the first voice samples (see "Their voice, when there's an episode to make"). If
the player says yes to a clone then, the creation recordings help train it, and their seal
is pressed from the loudness of those recordings. This is where the `TODO(bardcast)` in
`packages/brand/src/marks.ts` gets real data. If they say no, the character is still saved, and the
seal stays unpressed.

**Friends are waiting** (2026-12-31). Someone making a character from an invite can stop after the first answer and a
name: "Meet Wren". Clef's likeliest species, class and background fill in whatever isn't settled (`suggestRest`),
marked `suggested`, and the card shows them as our best guess, to change there. Personality is never guessed: the
campaign learns it from what they say. Nothing's kept until they say so, and "Go in as Wren" on that first page
keeps them and takes their seat. "Answer more first" is the whole conversation, with a way to stop at any question.
**The walk still goes up the screen**, to a door they can see. In a campaign the party walks down it, because what's been
said is behind them.

**Joining.** The player picks a character, the seat is created at the table's level, and the DM sees
them arrive.

## Where creation recordings live

**Decided 2026-10-07: a private space per player.** Campaign recordings belong to the campaign's
space. Creation happens outside any campaign, so its recordings need a home of their own, and none
of the existing rows in Antiphony's authority table fit (`antiphony/specs/atproto-authority-model.md`,
D6):

- **"A solo user's own post"** (authority: the user's DID) fails Antiphony's custody check, because
  a player's DID is their own Bluesky DID, pointing at their own PDS.
- **The player's repo** is public, and these are raw voice recordings used for cloning.

So each player gets a **private space** under Bardcast's DID:

- **One per player, not per character** (`SpaceTypes.player` in `packages/domain/src/nsid.ts`,
  `skey` the player's DID). Every character they make records into it.
- **Created when they start their first character**, not at sign-up, so a player who only listens
  never gets one. Later characters reuse it.
- **Only that player can read it** (`managing-app` policy; Bardcast answers yes for them alone). The
  narrator's questions are prompts in the space and the answers are replies, so they inherit it.
- **Bardcast keeps the raw audio.** What travels with the player is what's in their own repo: the
  profile and the sheet versions.
- **Bardcast's DID is the author segment** of every recording in the space, and the player is the
  `authorDid` facet (decided 2026-10-11, Antiphony D8; see
  [`integration-with-core.md`](integration-with-core.md)).

**Revised 2026-11-01** (Antiphony's `specs/audio-service-and-groups.md`): the space becomes the
player's own personal space, under **the player's DID** as both authority and author, and the
raw audio is the player's, not Bardcast's.

**Built 2026-12-24.** The player's answers are saved in a private space in their own account
([`spaces-beta-readiness.md`](spaces-beta-readiness.md), "The player's own space"). Anyone whose account
can't, and everything recorded before, stays in the space above. So do the narrator's questions.

## Prerequisites (true today)

- **Characters are written to the player's own account** (built 2026-12-23,
  `use-cases/publish-character.ts` behind the `PlayerRepo` port). See
  [In the player's own account](#in-the-players-own-account).
- **The corpus is still wipeable.** That makes now the cheap moment to move the sheet
  (`character-model.md`, "Why now").

## Build order

Steps 1, 2 and 4 are built. Step 1 still lacks two things: the profile-key change in the web app
(the lexicon says `tid`, but the app still keys a joined character by the player's DID), and the
NSID swap, which waits on a domain. Antiphony's spec records the model (D2, D6). `docs/build-log.md` (M3b) tracks
what's left.

1. **Model.** *Built.* Lexicons: profile keyed by `tid` with a `sheet` ref to the current version;
   the sheet as immutable versions with an advancement log, equipment and `prev`; a new
   `campaign.seat` and `campaign.action`; campaign `startingLevel`, `characterGuidance` and
   `gearPolicy`. Zod mirrors and the pure logic in `@bardcast/domain` (`sheet.ts`, `seat.ts`,
   `items.ts`, `action.ts`); the orchestrator's `use-cases/sheets.ts` and `use-cases/actions.ts`;
   insert-only sheet versions and actions, and seats, in all three `Store` adapters.
   `character-model.md`, `/your-data` and the consent copy say the sheet is yours.
2. **5e core.** *Built 2026-10-07* (`packages/srd`; see its README). An SRD 5.2 subset: classes,
   species, backgrounds, feats, equipment (weapons with damage, properties and mastery; armor with AC, Dex cap, Strength minimum
   and stealth), starting kits, skills and conditions. Spells, monsters and magic items wait.
   - **Source:** `5e-bits/5e-srd-api`, `packages/5e-database/src/2024/en` (checked 2026-10-07 at
     `05c109ea1f6b`). Its 2024 data is structured, not just prose: 12 classes with level tables and
     starting kits as item references, the 4 SRD backgrounds with ability options, feat and kit, 9
     species, 17 feats, 182 equipment entries. The older `5e-bits/5e-database` repo is archived.
   - **How:** an import script reads a pinned commit, validates every entry with Zod (it's outside
     data), keeps only the fields we use, and writes typed TS modules that are checked in. No
     runtime API, and every data change is a reviewable diff.
   - **Licensing:** 5e-bits' code is MIT; the content is Wizards' SRD 5.2, CC-BY-4.0. Their README
     still cites OGL 1.0a, which is out of date for 5.2, so our attribution cites SRD 5.2 under
     CC-BY-4.0 directly, plus the MIT notice for their compilation. It goes in `NOTICE` and on a
     credits line in the app.
   - **Source errors found and corrected** (`CORRECTIONS` in the importer, pinned by tests): Hide
     Armor is tagged light armor (SRD: medium), and Human is Medium only (SRD: Medium or Small). The
     source also has some UTF-8 damage ("artisanâ€™s"), repaired on import.
   - Spot-check against the SRD itself in tests (longsword 1d8 slashing, versatile 1d10, mastery
     Sap; chain mail AC 16, Strength 13, stealth disadvantage).
3. **AC and attacks.** Armor class and attack and damage bonuses from equipped items, read from
   `@bardcast/srd` (armor category, Dex cap, shield, weapon damage and properties), with the
   +1 to +3 bonus on top.
4. **Creation use-cases.** *Built 2026-10-28* (`packages/domain/src/creation.ts`,
   `services/orchestrator/src/use-cases/creation.ts`, routes under `/api/creations`), against the
   `Store` and the ports, with fakes in tests (see [Session zero](#session-zero-out-loud)):
   - a saved **creation** with its turns: prompt, the reply, the attribute being asked about,
     and Clef's read after the reply;
   - `startCreation`: makes sure the player's space exists (`AntiphonyGateway.ensureSpace`, already
     built) and posts the opener;
   - `answerCreation`: takes a reply, asks Clef to re-read the whole conversation, settles what
     crossed the line, and either asks the next follow-up or, at `MAX_TURNS`, asks the player to pick;
   - `pickAttribute`: the player's pick when the conversation didn't settle it;
   - `proposeCharacter`: once the attributes are settled, the card's prose (`NarrativeWriter`) and
     Clef's suggested ability-score placement;
   - `reviseLine` (re-asks one line) and `confirmCharacter` (writes the profile and the first
     sheet version through `sheets.ts`);
   - `confirmName` and `advanceCreation` (fetches a pending transcript, retries a failed step);
   - port additions: `NarrativeWriter.writeQuestion`, `writeCard` and `reviseCardLine`;
     `AudioRenderer.renderLine` (ElevenLabs, in the narrator voice); an optional `audio` on
     `AntiphonyGateway.createPrompt`; and creations in all three `Store` adapters.

   Still to do here:
   - ~~**A real `NarrativeWriter`.**~~ *Built 2026-10-28* on Claude
     (`adapters/anthropic/narrative-writer.ts`). It writes the questions and the card with
     structured outputs, in the narrator's voice from `docs/brand.md`. The player's words are
     marked as theirs, never instructions. A quote that isn't word for word theirs is still replaced
     by `proposeCharacter`. Chapters are written by the same adapter since 2026-12-22 (`docs/build-log.md`, M5).
   - **Starting equipment and the origin feat.** Class and background starting kits come from
     `@bardcast/srd` but aren't put on the first sheet yet.
   - **Who a narrator prompt is attributed to.** It's posted with the player's DID as the acting
     actor, because it's the only DID the conversation has. Bardcast's DID is its author segment
     (`spaceAuthor: "authority"`), while the player's answers carry the player's DID
     (`spaceAuthor: "actor"`, 2026-11-01). Revisit with the move to the player's personal space,
     where the narrator is a second writer.
5. **Screens.** *Session zero and the reveal built 2026-10-28* in `apps/web`
   (`screens/SessionZero.tsx`, `screens/RevealCard.tsx`, at `/characters/:id`):
   - **Session zero.** Your characters has "Make a character", and lists characters made and half made
     ("pick up where you left off").
   - **Answering.** Each question has a play key that fetches a fresh link to the narrator's voice
     (`GET /api/creations/:id/turns/:n/audio`; never stored). The player answers out loud with the
     shared recorder (`@phonicfactory/antiphony-capture-kit`) or types instead. A choose question also has tap
     buttons, and the screen checks back while an answer is being transcribed and read.
   - **The name and the reveal.** The player confirms the name the narrator heard. The card has
     "not quite" on every line of its front. On its back the player places the standard array and
     picks the background's increases.
   - **The invite flow's character picker** (built 2026-10-28). An invite code shows the table, its
     starting level and the DM's guidance, then "Who are you bringing?". The player picks one of
     their characters, or makes someone new for this table and takes the seat when they're saved.
     `takeSeat` (`use-cases/seats.ts`) branches the seat from that character's current sheet, one
     seat per player per table. The party still lists players; which character each one brought
     is read off their seat (`partyOf`), so a table's party shows characters by their own ids.
   - **Still to do:** pressing the seal from the player's voice (the "Set up my voice" step
     goes to the existing consent screen, whose voice hook is still a local stub), and the table's
     starting kit on a new seat.
6. **Projection.** Write profile, sheet and seat records once repo scopes land.

## In the player's own account

Decided and built 2026-12-23. The `Store` is still the source of truth; what's in the account is a copy.

- **Only after a yes.** Records there are public. Keeping a character says so beside the button and is
  the yes; so is importing one from rpg.actor. A character from before this stays with Bardcast until
  its player says yes in Your characters. An older installed app doesn't send the yes (`toAccount`), so its
  characters wait to be asked about too.
- **What goes:** every sheet version, oldest first, then the profile that points at the current one. The
  URIs and CIDs are the ones seats already hold; a copy that comes back with another CID is reported.
- **Each version is sent once.** If the player deletes one from their account, it stays deleted.
- **It never holds up saving.** The copy is sent after the answer. If their provider is down it's
  tried again every 15 minutes, then less and less often, down to once a day. A new version follows
  the same way.
- **Signed out, or signed in before we asked for the permission:** Your characters says to sign in again,
  and it's tried again as soon as they're back.
- **The voice profile isn't sent.** It names the voice clone at ElevenLabs, and everything there is
  public. Since 2026-12-24 sign-in doesn't ask for the permission either.
- **Before progress can come home** (`bringProgressHome`, not in the app yet): the levels and gear come
  from a campaign, and would be public. The player has to be told that when they're asked.

## The walk

**Since 2027-01-02 the conversation on it is a chat,** with the same wax and bubbles as a campaign's, and it teaches how that works
([`onboarding.md`](onboarding.md)). What's asked, and how it's settled, hasn't changed.

Decided 2026-12-22. Session zero is drawn as a walk from the campfire to the tavern
(`apps/web/src/screens/CreationWalk.tsx`), in the same woods as the home page.

- Someone who signs in with no character and no campaign goes straight onto it (`arrival.ts`). They
  can leave by the menu or their seal, and pick up where they'd got to.
- They start as a blank figure. Their cloak takes their voice's colour with the first answer, their
  clothes come with a class or background, and their face comes with the name.
- Every answer is a few steps and everything it settles is a longer stretch (`walkProgress.ts`), so
  the number of questions never shows as a count. The door is reached only when nothing's left to ask.
- At the door they meet the character. Keeping them is going in: that's when they're done.
- With an invite, going in is joining that campaign. Without one, they're in The Lantern, and can
  read their sheet, host a campaign, or wait for an invite.

### Their voice, when there's an episode to make

Decided 2027-01-02. It replaces being asked on the walk: until there's an episode, what somebody says is only recordings, and there's nothing to
clone a voice for.

- **Asked in the campaign's chat** (`components/campaign/AskForVoice.tsx`), once everyone's sheet and answers are ready and voices are all the episode is
  waiting for. Only whoever hasn't got one is asked. Nothing is cloned without a yes.
- **No is an answer, and doesn't stop the episode** (`ROADMAP.md`, choice 3). Their character speaks in a stock voice, a different one for each while there
  are enough (`stockVoicesFor`). They aren't asked again, and neither is somebody who took their voice back. They can change their mind under You.
- **The episode waits only for people who haven't answered,** or who said yes and haven't recorded enough yet.
- **Built as soon as they say yes,** from what they've already said: their longest answers from making characters, then their newest from campaigns, eight
  at most (`trainVoiceIvc`). If they've only ever typed, the next answer they record finishes it.
- **The DM sees how each of them will sound, and whose answer is missing,** beside each character in the console.

## Navigation

There are no tabs (decided 2026-12-22). A **menu** slides in from the left (`components/SideMenu.tsx`):
The Lantern (home), Your characters, then your campaigns, each marked if something's waiting in it, then
starting or joining one. **Your characters** lists each with its name and concept, and "Make a character".
**Your seal**, top right, opens You: your voice, seal, alerts and account.

A character that isn't finished can be thrown away from its own page with "Start over", which asks
first. Its recordings are deleted from the player's account and from Antiphony; ones kept only at Antiphony
stay there, unused. A saved character can't be thrown away this way.

## Still open

1. **Campaigns with fixed characters.** A campaign like the Green Knight may cast its own
   characters (Gawain, not a player's invention) and not accept generated ones. Such a campaign
   would offer pre-made sheets to claim instead of "Bring a character". That needs a campaign-level
   setting (`characterPolicy`: bring your own, pre-made only, or either) and a way for a pre-made
   sheet to become, or not become, the player's own. To decide later.

2. **The narrator's voice.** Pick a stock ElevenLabs voice and give it a short style note in
   `docs/brand.md`, so it sounds like the friend who runs the game, not a movie trailer. The
   `NarrativeWriter` writes its follow-ups to that note too.

3. **Replies to replies.** Session zero is a conversation, and so is a table. Antiphony has only
   prompts and replies to them, so for now each narrator turn is a new prompt and Bardcast's
   `Store` holds the conversation. If Antiphony adds replies to replies (being worked out alongside
   VoxPop), one way would follow Bluesky: every reply carries a `root` and a `parent` StrongRef,
   and lives in, and is readable under the same rules as, its root prompt's space. Then creation's
   conversation moves into Antiphony.

4. **Tuning.** `SETTLE_AT`, `SETTLE_MARGIN` and `MAX_TURNS` are starting guesses. Set them from real
   session-zero conversations once there are some.
