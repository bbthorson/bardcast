# Play: places, battle and the path

**Status: steps 1 and 2, the spaces and the path, are built (2026-12-25). The rest is a plan.** Written 2026-12-25. It builds on [`places.md`](places.md) (the tavern and
the camp, which exist) and [`table-talk.md`](table-talk.md) (the chat, which exists), and says how playing should feel
across all of it: where you are, when you roll, and how the DM answers.

## What's decided

1. **A campaign is one chat.** Where the party is changes what's around the chat and who can act, never the chat itself.
2. **There are places, there's battle, and there's the path.** Resting and exploring are both places. Battle is
   something that happens in one. The path is what's between them.
3. **The path is where open banter happens, and it's the characters talking.** The players talk "At the table", which is
   always open beside it.
4. **A roll matters because of what the DM does with it.** The number isn't the ending. The DM's answer is.
5. **The DM and a player can talk alone, and the DM owns that space.** In a campaign, two players can't talk without the DM, for
   now: the DM runs the world and needs to know.
6. **A space is who may hear something, and nothing else.** Decided 2026-12-25; see "Spaces" below.

7. **Friends can walk a trail with no campaign**, by invitation only. Agreed 2026-12-25; see "A trail with no campaign" below.

What's marked *proposed* below is still to agree.

## Where you are

| | Things to walk over to | Turn order | Something at stake | What you do |
|---|---|---|---|---|
| **Place, resting** (a tavern, a camp) | Yes | No | Rarely | Moments, in any order |
| **Place, exploring** (a ruin, a cellar) | Yes, some hidden until found | No | Yes | Moments, and actions that roll |
| **Battle**, in any place | Yes | Yes | Yes | Actions, when you're up |
| **The path** | No, the party moves together | No | No | Talk, in character |

One is on at a time, and it's worked out rather than stored: a battle if one's on, otherwise the open place, otherwise
the path. Moving between them is the DM's, except setting out, which waits for everyone ([`places.md`](places.md),
"Setting out"). Each move shows in the chat as a line in the world's voice: "The party made camp".

### Places

Resting and exploring are the same thing built once. Exploring adds:

- **Danger**, which the DM sets on the place. In a dangerous place an answer can be an action, and actions roll.
- **Hidden moments.** Something in the room nobody has found yet. The DM shows it when somebody looks in the right
  place, or rolls well enough. The server never sends a hidden moment to a player, just as it never sends a draft.

A dangerous place is a new entry in `PLACE_TEMPLATES`, not a new screen.

### Battle

A mode the DM switches on where the party already stands. It adds initiative as `table-talk.md` describes it (the order
in the chat, only whoever's up makes a main post, everyone can still reply, nobody can hold it up) and goes when the DM
ends it.

- **Named spots, not a grid** (*proposed*). "By the door", "behind the altar": the place's own spots, easy to say out
  loud and to tap. In the same spot, you can reach each other. The next spot is one move. Further needs a bow or a
  spell. A grid gives exact distances, but it's fiddly on a phone and nobody can say it in a voice note.
- **The DM plays the foes.** Bardcast rolls for them. It has no monster data (`@bardcast/srd` doesn't include any), so
  the DM gives a foe a name, and a bonus if it needs one.

### The path

What the party's on whenever no place is open. The woods go by behind the chat, and people talk.

- **What you say on the path is mostly a prompt, and anyone can reply.** "Bram, why did you leave home?" It can be a question
  or just a remark, to one person or to everyone. It's a post of its own in the chat, with replies under it, one level deep
  as everywhere else. So there's usually something to respond to, and players finally ask each other things.
- **Where you talk says who you are.** The path is the characters, replies included. The table is the players. Nobody
  flips a switch before a joke, and the button says which: "Say it as Wren", "Say it at the table".
- **It counts.** It shows who the character is, so it can shape their traits as an answer does, and an episode can use it.
- **It can't change what happened.** Nothing is rolled, won or lost. Those need a place.
- **"That was me"** moves something you said to the table, and it stops counting. People will break character.
- **If nobody knows what to say**, the DM or Bardcast drops in something to talk about: "Bram hasn't said a word since the
  bridge." Being asked to perform with nothing to respond to is what makes people shy, so this matters most.
- **It fills the waiting.** A chapter being written, somebody who hasn't answered yet: that's time on the path, and it's
  dead time today. The episode arrives here, so people talk about it here.
- **It's never a chore.** Nothing on it has to be finished, and nobody is alerted to it except whoever was
  replied to, and everyone when a quiet campaign gets talking (`table-talk.md`, rule 6).
- Now and then something stops the party. That's the DM opening a place.

Everywhere else, main posts are your character and replies are you (`table-talk.md`). That can't hold here: characters
bantering means characters answering each other.

**Built 2026-12-25**: `use-cases/path.ts` and `talk.ts`, and `packages/domain/src/path.ts` for the things to talk about.

- The bottom of the chat gets "The path", with who it's to: everyone, or one character. A DM who isn't playing can speak
  there too, as the DM, to give them something to talk about. What the DM says teaches nothing, but the writer sees it.
- When nobody's said anything for six hours, a line from the world offers something (each land's `starters`, in `LANDS`), about whoever hasn't
  spoken if others have. It's never about the person reading it, and nobody's phone rings.
- A player needs a character to talk on the path. A reply from an app too old to know about it is kept as table talk,
  because that app tells people it won't count.
- An old thread stays open once the party's moved on. A reply there is still the character, and counts at the end of the
  next stretch.
- **The party walks down the road just above the wax** (2026-12-31, `components/campaign/Party.tsx`), so what's been said falls
  behind them. They walk for a few seconds after somebody speaks and while a voice plays, then rest. Whoever's playing stands out.

#### Where path talk is kept

**In the same places as an answer, with Antiphony for the audio.** A path post is saved in its speaker's own account, in the
campaign's space, and a reply in an account names the post. Someone whose account can't save theirs has it kept at
Antiphony, where every recording has to answer something: it answers one standing "On the path" prompt, as table talk has
its own. Either way Bardcast keeps what each is under, who it follows and which character said it (`table_talk`).

- **It's learned from when the stretch ends, not as people talk.** That's when a place opens or a chapter is written. What's
  been learned can't be cleanly taken back, and "That was me" has to work until then. A recording whose words come later is
  read when they do.
- **"That was me" moves a post to the table with its replies**, or one reply by itself. After the stretch ends it can't move.
- **Each recording goes in one chapter** (`sourcePrompts`). A reply to an old post goes in the next one.
- **How ready the party is doesn't count path talk until the stretch ends.** A DM waiting on it can ask a question, or open a
  place.
- **Deleting a post leaves its replies.** Its place in the chat says it's been deleted.

## Spaces

**Built 2026-12-25**: `use-cases/campaign-space.ts`, `private-questions.ts` and `space-access.ts`.

**One space for each set of people who may hear something.** Not one per place, battle or stretch of path: those all have the
same listeners. A new space is only ever for different listeners.

| Who may hear | Space | Owner | What goes in |
|---|---|---|---|
| **The whole table** | `space.campaign`, one per campaign | The DM's account | Questions, answers, path posts, replies, table talk |
| **One player and the DM** | `space.whisper`, one per player in a campaign | The DM's account | Secrets, answers only the DM hears, talking alone |
| **One player** | `space.player`, one per player | Their own account | Making a character (built) |

Every recording is saved in its speaker's own account, whichever space it's in. Chapters, rolls and seats are the table's, and
stay with Bardcast.

### What changed

1. **Only what the whole table may hear goes in the campaign's space.** It used to hold everything players say, with Bardcast
   alone keeping the secrets apart ([`campaign-recordings.md`](campaign-recordings.md)). Secrets and answers only the DM hears go in
   that player's private space instead.
2. **The DM's questions are saved in the DM's account.** They were at Antiphony under Bardcast's DID, while the answers were in
   players' accounts. With questions from players on the path, the DM's would be the odd ones out, and a question and its
   answers can only be read together when both are in accounts.
   - Put to the whole table: the campaign's space, even if only the DM hears the answers. The answers go in each player's
     private space.
   - Put to one or a few: each one's private space gets it, as copies do at Antiphony (`private-questions.ts`).
   - A typed question is a record with no audio. Antiphony only takes posts with audio, so it isn't sent there. It has
     nothing to transcribe or play.
3. **Antiphony stays the fallback,** with the same rule: its campaign space for the table and its whisper space for the two.
   Their addresses are random too, and the table `space_keys` says whose each one is
   (`antiphony-spaces.ts`). There, an answer has to reply to something Antiphony holds, so a question in the DM's account is copied the first time
   somebody whose account can't take their answer needs it.

### Who can open them

| Space | Read | Write |
|---|---|---|
| Campaign | The DM and Bardcast | The DM and the party |
| Private | The DM, that player and Bardcast | The DM and that player |

**Players still hear the campaign through Bardcast, not from the space.** Any other app one of them signs in to could otherwise
download everyone's voice. But everything in it would be right for them to hear, so this can be opened later by changing
Bardcast's answer in `checkSpaceAccess`, without moving a recording. With secrets mixed in, it never could be.

### Costs and limits

- **One more permission.** Each kind of space is asked for by itself (`adapters/atproto/scopes.ts`), so everyone is asked
  for this one the next time they sign in. Until they have, their private side is kept at Antiphony.
- **A private space's address is random** (2027-01-01), because an address never says whose a space is. Bardcast keeps whose
  each one is (`private_spaces`). A space keeps the address it was made with, because every recording's address includes it.
- **The DM's account makes a private space the first time something needs one**, using the DM's saved sign-in. If that has
  lapsed it's kept at Antiphony, and tried again the next time.
- **Nothing already saved moves.** A recording's address names its space. Campaigns started before this keep working as they are,
  secrets included, so their space must never be opened to the party. There's one, a test: start a new one.
- **A space isn't encryption.** The account hosts, Bardcast and Antiphony can all read what's inside.
- **Read answers by space, never by question alone.** An answer only the DM hears names the question the whole table saw, and
  Antiphony's thread for a question spans spaces. Bardcast's own list of answers (`kept_answers`) says which space
  each is in, by its address, and `campaign-space.test.ts` holds that no player is ever sent another's.
- **Leaving stops someone listening.** It doesn't take back what they left in the space, so Bardcast stops playing it and has Antiphony
  delete its copies ([`campaign-recordings.md`](campaign-recordings.md), "Decision 2").
- **If the DM's account goes, so do the campaign's spaces.** The recordings survive in each speaker's account. A group account
  for the table avoids that and stays optional.

### Tried on real accounts

On 2026-12-25, from a phone, with one Bluesky account as the DM and another as a player, and a temporary Worker standing in
for Bardcast. The types of space weren't published.

- The DM's account made a space for the table and two private ones, and saved a typed question and a private note.
- The player saved a private answer naming the table's question. With the DM signed out, Bardcast read it and its audio,
  byte for byte the same.
- The player was kept out of their private space while `checkAccess` said no, and let in once it said yes, with nothing
  remade. They could then read the DM's note.
- They couldn't open another player's private space, or the table's.
- When they wrote in another player's space, their own provider saved it, and the DM's asked Bardcast and was told no. So
  **Bardcast must never read a private space for anyone but its two people**, whatever is in it.
- Deleting the answer, and then the spaces, left nothing to read.

**Not tried:** Antiphony getting the words from a private answer. The answer fits its rules, but it wasn't sent.

## Rolling

Today Bardcast rolls while it writes a chapter, from the real sheet, and players only find out in the episode. Nobody
throws a die, or knows one was thrown for them.

### A turn that rolls

1. **You say what you try.** "I sneak past the guard."
2. **The die tumbles** while Bardcast gets the words and works out which ability it calls on. Dice take time to roll, so
   the wait is part of it.
3. **It lands in the chat**, under what you said, on smoked glass, for everyone: "Wren rolled 7 (4 + 3)".
4. **The DM says what happens**, out loud. This is the payoff, so it's a main post, and it's what the DM is asked for next.

You can react to the roll by replying, as anyone can. It's never asked for.

### Rules

- **Bardcast picks the number**, on the server, the moment the ability is known, and keeps it before anyone sees it.
  Closing the app doesn't get you another. Once it's thrown, neither the roll nor what you tried can be done again.
- **Which ability** is Clef's pick from the six, from what was said (`DecisionModel`). When it isn't sure, the player picks
  between its two likeliest. The bonus is the one on the sheet as played (`playSeat`, `modifierFor`).
- **No difficulty number is needed.** The DM sees the total and decides. They can ask Bardcast for a target if they'd
  rather be told whether it worked. A 1 or a 20 always says so.
- **What it costs is the DM's to confirm.** Bardcast suggests it from what the DM said ("lose 3 hit points", "drop the
  rope") and nothing changes until they tap yes. As in chapters, a failure doesn't kill anyone.
- **When it rolls:** the DM says so when they ask. In a dangerous place and in battle that starts switched on. The DM can also
  call for a roll on something already said.
- **Bardcast rolls without asking** for initiative, for foes, and for anything the player shouldn't know was rolled. Only
  the DM sees that last kind.

### What it needs

- **Somewhere to keep a roll made between chapters.** A `CampaignAction` has to name its chapter, and there isn't one yet.
  So a roll is kept as app state, with the answer it came from and the DM's ruling, and committed as an action when the
  chapter written from it is finished. Until then a character's sheet shows it as what's happened since the last chapter.
- **A roll with no difficulty.** `RollLogEntry` requires a `dc` and an `outcome`. The lexicon and the Zod schema both change,
  and old entries must still read.
- **The chapter must use the rolls people made, and what the DM ruled.** It plans its own checks today
  (`generate-chapter.ts`). It gets these as facts, never rolls for them again, and only rolls for what nobody has.
- **Faster words.** They took about 20 seconds when last timed, which is a long tumble. Measure it again now that Antiphony
  tells Bardcast when they're ready. If it's still over about 5 seconds, let the DM name the ability when they ask, so
  the die can land straight away.

## Recording

- **Your turn:** listen back before sending, as today. It goes in the story.
- **A reply, or anything on the path:** let go and it's sent, with a few seconds to take it back. Banter should be quick,
  in character or not.

## Talking alone with the DM

Agreed 2027-01-01 ([`group-chat.md`](group-chat.md), "Only the DM"): it's in the player's own stream, marked, and not a screen of its own.

A player can already tell the DM a secret, and the DM can ask one player something only they hear. Neither can go back
and forth. This makes it a conversation: one for each player and the DM, in the same place every time, that either can
start.

- **It's kept in that player's private space**, which the DM's account owns ("Spaces" above). Unlike the campaign's space, the
  player can read this one: it holds nobody's voice but theirs and the DM's.
- **An answer stays where it was given.** If the DM follows up on one privately, what comes next goes in the private space and
  the answer doesn't move. Nobody can change who hears something after it's said.
- **Bringing something into the open** takes a yes from whoever said it, and saves a new copy where the party can hear it.
- **It teaches nothing**, as secrets don't: no trait, no quote, no chapter, unless it's brought into the open.
- **Secrets are part of it.** New ones are said here. Ones already told stay where they are.

**What Antiphony has to do with it.** Very little. Bardcast can start without any change there: Antiphony already takes recordings from
private spaces in people's accounts, and lists them by space. One trap: its full thread for a question
includes every recording kept in someone's account that names that question, whichever space it's in. So a private
message must be read by its space and never by its question. Antiphony's own plan (`specs/private-conversations.md` in that
repo) makes this a feature any app can use, Vox Pop first.

## A trail with no campaign

Somebody who's made a character and has no campaign has nothing to do. On a trail, friends' characters talk to each other
on the path without a DM: bring a character and talk. It's the easiest thing to ask a friend to, because nobody has to
learn to run a game first. It's also cheap to run. It needs recordings and their words, and none of what costs most:
writing chapters and speaking them in cloned voices.

**Friends only.** You join by an invite link, as with a campaign. There's no finding strangers: that would need blocking,
reporting and moderation.

### What's in it

- **The path, as built:** saying something to everyone or to one of them, replies, "That was me", and the table beside it.
- **Things to talk about, sooner** (*proposed*: after a few hours, not six). With no DM, Bardcast is the only one to offer them.
- **Nothing that needs a DM:** no questions, places, rolls, secrets or chapters.

### How it's kept

- **A trail is a campaign with nobody running it** (*proposed*): the same record, marked as a trail. The chat, invites, seats,
  spaces and live updates then work as they are.
- **Whoever starts it owns its space**, as a DM does, and brings a character like everyone else. That gives them no say over
  the others and nothing extra to hear. There are no private spaces, because nothing on a trail is private.
- **Characters still grow.** How somebody talks stays with the character wherever they go, as now. Their traits belong to
  their seat, so what a trail shows about them stays on that trail, just as a campaign's does.
- **A stretch ends when it's been quiet for a day** (*proposed*). No place opens and no chapter is written, so nothing else would
  end it. "That was me" works until then.

### Becoming a campaign

- **Whoever started it can become its DM**, and it carries on in the same chat and the same space. Everyone is told first,
  because the DM hears and does more than a friend does.
- **What was said before that stays out of the story** (*proposed*). Nobody was talking for an episode.
- **If someone else wants to run it, they start a campaign** and everyone brings their character. A space can't change
  owner, and neither can the recordings in it.

### What has to come first

- **Leaving.** Built for campaigns (`use-cases/leaving.ts`): a player can leave, and the DM can take one out. A trail has no DM, so it
  still needs deciding who can take someone out.
- **Who can start one.** Only people who've been invited to host can start a campaign, and only they're asked for permission to make its
  space. On a trail that would leave most people waiting again. *Proposed:* anyone with a character can start one, up
  to three at a time, and they're asked for the permission when they start their first.
- **What it costs to run**, measured on a real group first: recordings and words per person per week.

If Bardcast ever charges, a trail is the natural free part, and episodes what people pay for. Nothing here depends on that.

## Tidying up, found while planning

- **"At the table" may not need its hidden question.** Bardcast keeps one because it believed every recording has to answer
  something. Antiphony takes one that answers nothing, so talk could stand on its own.
- **The chat looks up recordings one at a time.** Antiphony can return 25 at once.

## Order

Each step ships on its own.

1. **Spaces.** First, because a recording can't change spaces once it's saved. **Built 2026-12-25.**
2. **The path.** Posts from players, with replies, sent as soon as you let go. The one that most makes it a group chat.
   **Built 2026-12-25.**
3. **Rolling.** The die in the chat, the DM's ruling, and the chapter using both. Before battle, because a fight is mostly
   rolls.
4. **Talking alone with the DM.** The space is there from step 1, so this is the screen.
5. **Exploring.** Dangerous places and hidden moments.
6. **Battle.** Initiative and spots.

**A trail with no campaign** comes once a real table has used the path. If people don't enjoy talking there with a DM, they won't
without one. Leaving can be built any time before.

The DM asking by talking, in the same chat (`table-talk.md`, step 3), is needed for step 3: the ruling is the DM's voice.

**Done when** a real table has gone from camp, along the path, through one dangerous place with a fight in it, and into an
episode that uses the rolls they made.

## Still to agree

1. **Spots or a grid** in battle. Proposed: spots.
2. **Do players see a foe's rolls?** Proposed: yes, in battle. It's fairer, and more fun.
3. **Can the DM change a roll?** Proposed: no. They decide what it means instead.
4. **Who can start a trail?** Proposed: anyone with a character, up to three at a time.
5. **When does a stretch of trail end?** Proposed: after a quiet day.
6. **Does what was said on a trail go in the story once it's a campaign?** Proposed: no.
