# Play: places, battle and the path

**Status: a plan. Nothing here is built.** Written 2026-12-25. It builds on [`places.md`](places.md) (the tavern and
the camp, which exist) and [`table-talk.md`](table-talk.md) (the chat, which exists), and says how playing should feel
across all of it: where you are, when you roll, and how the DM answers.

## What's decided

1. **A campaign is one chat.** Where the party is changes what's around the chat and who can act, never the chat itself.
2. **There are places, there's battle, and there's the path.** Resting and exploring are both places. Battle is
   something that happens in one. The path is what's between them.
3. **The path is where open banter happens.**
4. **A roll matters because of what the DM does with it.** The number isn't the ending. The DM's answer is.
5. **The DM and a player can talk alone, and the DM owns that space.**

What's marked *proposed* below is still to agree.

## Where you are

| | Things to walk over to | Turn order | Something at stake | What you do |
|---|---|---|---|---|
| **Place, resting** (a tavern, a camp) | Yes | No | Rarely | Moments, in any order |
| **Place, exploring** (a ruin, a cellar) | Yes, some hidden until found | No | Yes | Moments, and actions that roll |
| **Battle**, in any place | Yes | Yes | Yes | Actions, when you're up |
| **The path** | No, the party moves together | No | Now and then | Talk |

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

- **Talking needs nothing to hang under.** On the path what you say is a line of its own in the chat, and the talk button
  says so.
- **Who's talking, you or your character, is open.** See "Who's talking on the path" below.
- **It fills the waiting.** A chapter being written, somebody who hasn't answered yet: that's time on the path, and it's
  dead time today. The episode arrives here, so people talk about it here.
- **It's never a chore.** Nothing on it has to be finished, and nobody is alerted to it except whoever was replied to.
- Now and then something stops the party. That's the DM opening a place.

#### Who's talking on the path

Reopened 2026-12-25. Everywhere else, main posts are your character and replies are you. That doesn't carry over: characters
bantering means characters *answering each other*, and answers are where people talk as themselves.

| | How it works | Trouble |
|---|---|---|
| **A. The characters talk** (*proposed*) | Everything on the path is in character, answers too. "At the table" stays open beside it for the players | Some people are shy of performing with nothing to respond to |
| **B. The players talk** | Nothing on the path counts | The walk between places is when a party gets to know each other, and none of it would be in the story |
| **C. You choose each time** | A switch on the talk button | Everyone has to remember which they are before every joke |

A needs no switch, because **where you talk says who you are**: the path is the characters, the table is the players. If
it's A:

- **It shows who the character is**, so it can shape their traits as an answer does, and an episode can use it.
- **It can't change what happened.** No rolls, nothing lost or won. Those need a place.
- **"That was me"** moves something you said to the table, and it stops counting. People will break character.
- **To help anyone who's stuck**, the DM or Bardcast can drop something to talk about: "Bram hasn't said a word since the bridge."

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

A player can already tell the DM a secret, and the DM can ask one player something only they hear. Neither can go back
and forth. This makes it a conversation: one for each player and the DM, in the same place every time, that either can
start.

- **The DM's account owns the space.** It's `app.bardcast.space.whisper`, the type that exists, keyed as it is now
  (`whisperSpace`), under the DM's DID. What each of them says is saved in their own account.
- **Who can read it: the DM, that player, and Bardcast.** Unlike the campaign's space, the player can read this one: it
  holds nobody's voice but theirs and the DM's. `checkSpaceAccess` answers for it, once it accepts the DM as that space's owner.
- **An answer stays where it was given.** If the DM follows up on one privately, what comes next goes in the private space and
  the answer doesn't move. Nobody can change who hears something after it's said.
- **Bringing something into the open** takes a yes from whoever said it, and saves a new copy where the party can hear it.
- **It teaches nothing**, as secrets don't: no trait, no quote, no chapter, unless it's brought into the open.
- **Secrets move here.** New ones are saved in this space. Ones already told stay where they are.
- **If an account can't**, that side is kept at Antiphony, in the whisper space there, as now.

**One more permission.** Sign-in asks for the campaign's type of space only (`adapters/atproto/scopes.ts`), so this asks
everyone again the next time they sign in. Until they have, it works from Antiphony. Reusing the campaign's type would
avoid asking, but then one type of space would mean two different sets of readers, and the type can't be changed later.

**What Antiphony has to do with it.** Very little. Bardcast can start without any change there: Antiphony already takes recordings from
private spaces in people's accounts, and lists them by space. One trap: its full thread for a question
includes every recording kept in someone's account that names that question, whichever space it's in. So a private
message must be read by its space and never by its question. Antiphony's own plan (`specs/private-conversations.md` in that
repo) makes this a feature any app can use, Vox Pop first.

## Tidying up, found while planning

- **"At the table" may not need its hidden question.** Bardcast keeps one because it believed every recording has to answer
  something. Antiphony takes one that answers nothing, so talk could stand on its own.
- **The chat looks up recordings one at a time.** Antiphony can return 25 at once.

## Order

Each step ships on its own.

1. **The path.** Talk as lines of their own when no place is open, sent as soon as you let go. The smallest step, and the one
   that most makes it a group chat. Who's talking there has to be settled first.
2. **Rolling.** The die in the chat, the DM's ruling, and the chapter using both. Before battle, because a fight is mostly
   rolls.
3. **Talking alone with the DM.**
4. **Exploring.** Dangerous places and hidden moments.
5. **Battle.** Initiative and spots.

The DM asking by talking, in the same chat (`table-talk.md`, step 3), is needed for step 2: the ruling is the DM's voice.

**Done when** a real table has gone from camp, along the path, through one dangerous place with a fight in it, and into an
episode that uses the rolls they made.

## Still to agree

1. **Spots or a grid** in battle. Proposed: spots.
2. **Who's talking on the path?** Proposed: the characters, with the players at the table.
3. **Do players see a foe's rolls?** Proposed: yes, in battle. It's fairer, and more fun.
4. **Can the DM change a roll?** Proposed: no. They decide what it means instead.
