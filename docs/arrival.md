# Arriving: the mist and the tavern

**Status: a script to react to, 2026-12-23. Nothing here is built.** How someone new gets from the home
page to a character, and where everyone lands after signing in. When it's built it replaces the arrival
order in `docs/brand.md` ("Signing in through the smoke") and Up next as a page of its own.

## What we decided

1. **The first minutes of character creation are the tutorial.** There's no separate lesson, and every
   answer counts.
2. **The fog is where you sign in.** Call out who you are, or answer the voice.
3. **Sign in comes straight after the first answer.** Until then the recording stays on their device.
4. **rpg.actor is an offer at the tavern door**, never a requirement.
5. **The tavern is home.** Someone with a character and no campaign goes in. People and places in the
   room open settings and campaigns.

## What each beat teaches

| Beat | They learn |
|---|---|
| Campfire | This becomes an episode, with these people in it |
| First answer | Hear a question, answer out loud (or type) |
| Coming out of the mist | What I say decides who my character is |
| The road | It keeps going, at my pace |
| The stranger at the door | Some things only the DM hears |
| The tavern | Where everything is |

## The script

Lines in quotes are spoken. **[Buttons]** say what they do. "You" is a blank grey figure until beat 4.

### 1. The campfire

The home page as it is now: four friends at a fire, one empty place, "Answer tonight. Wake up in the
story." Scrolling still walks the party up the trail and tells the story of how a chapter gets made.

**[Start playing]** gets *you* up from the empty place. The others keep talking, and you can still hear
them as you walk away from the light.

### 2. The mist

Fog closes from the edges until the fire is a smudge. Two seconds, then stillness.

> *Someone is out here with you.*
>
> "Hold on. I can hear you, but I can't see you."
>
> "Who are you when nobody's watching?"

**[Answer out loud]** · [Type it instead] · and, quietly at the foot, *Been here before?* [Sign in]

- The microphone is only asked for when they press to answer.
- Under the button, in plain words: "Up to 90 seconds. It stays on this device until you sign in."
- Stuck? After ten seconds the voice helps: "Doesn't have to be true yet. Say the first thing."

### 3. Come closer

They've answered. The fog thins just enough to show a lantern.

> "Ha. All right. Come closer, so I know who to give this to."

The sign-in sheet: **[Continue]** with a handle, or [Create one on Bluesky]. In plain words: "Sign in to
keep your answer, and the character it turns into."

Turning back throws the recording away, and says so.

### 4. Out of the mist

They come back from signing in through the same fog, and it clears onto the road. The first answer is
sent and read while they walk. Their cloak takes its colour.

> "There you are."

Then the moment the whole thing is for: **something they said, and what it says about them.**

> *You said:* "I check the locks twice. Then I sit up anyway."
>
> *So far:* **cautious**
>
> "You're the one who stays awake. Every party needs one. Usually too late."

- The trait is only shown if the answer clearly says it, by the same rule that settles one today. If it
  doesn't: "I can't make you out yet. That's all right. Neither can you." Their words show either way.
- [That's not me] takes the trait off.
- If the words take more than a few seconds, they walk on, and this arrives when it's ready.

### 5. The road

Character creation as it is now: a question at a time, clothes with the class, a face with the name, and
"Should Bramble sound like you?" once there's a name. Leave whenever; it waits.

If their account already has an rpg.actor character, somebody passes with a lantern before the second
question:

> "Wait. Aren't you Bramble Thorne?"

**[Yes, that's me]** brings the character in and walks them to the door. [No, I'm someone new] carries on.

### 6. The stranger at the door

The character is finished, the card is agreed, and the light is on. A hooded figure is on the step.

> "Before you go in. Something you'd never tell the others."

**[Tell them]** · [Not tonight]

In plain words: "Only your DM will hear this. The party won't." With an invite, it's their first secret to
that campaign's DM, sent once they've joined. Without one, there's no DM to tell, so the stranger says
"Save it. Someone will ask," and it's only a lesson.

### 7. The Lantern

They go in. The Keeper is by the fire with a big book.

> "Bramble Thorne. Never heard of you. Good. Shall I put your name in the book? Other games read it."

**[Yes, add Bramble to rpg.actor]** · [Not now]

In plain words: "This puts Bramble in your account in the form other games that use rpg.actor can read."
If it fails: "The book's stuck. Bramble's safe, and you can try again whenever you like," and in they go.

**With an invite:** their party is at the table. "They saved you a seat." They're in the campaign.
**Without one:** they're in the common room, below.

## The tavern, as home

One room for everyone who's signed in. What needs them sits under the scene exactly as Up next does now,
with the one lit button, so it's never further away than it was.

```
   bar                door                fire
   (your characters)  (your campaigns)    (the Keeper: you and settings)

              your character, and who they know

   corner bench                           notice board
   (whoever's still in the mist)          (join with a code · host a campaign)
```

- **The door, towards the upper right: your campaigns.** Outside is the road, with a lantern for each
  one, bright where something's waiting. With one campaign, the door goes straight there. With none,
  it's shut: "Nobody's come for you yet."
- **The Keeper, upper right by the fire: you.** Under your seal, which stays where it is. They have the
  book: your voice, seal, alerts, rpg.actor, your data, signing out.
- **The bar: your characters.** Whoever you came in as is standing; the others are on stools. Tap one to
  read their sheet, or make someone new.
- **The notice board:** "Party seeking a fool or a healer" (join with a code), and a blank card (host).
- **Every spot has a written label and works from the keyboard,** and the menu stays. The room is the
  nice way round, never the only one.

## Where you land

| Who | Lands |
|---|---|
| Followed a link | Where it goes. New people go through the mist first, and the voice knows: "They're waiting for you. *The Thornwood Vigil*, isn't it?" |
| Pressed "Host a campaign" | Making one, no mist |
| Half-made character, nothing else | Back on the road, where they stopped |
| Anyone else with a character or a campaign | The Lantern |
| Signed in, with neither | The mist, already signed in, so beat 3 is skipped |

Someone still signed in never sees the mist on the way back.

## Before building

- **Holding the first answer.** Signing in leaves the page, so the recording has to survive in the
  browser's own storage, for an hour at most, and go the moment it's sent. Some browsers won't allow it:
  then the words they typed are kept, or they're asked again.
- **What's really in their account.** `/your-data` says characters and sheets are written to the
  player's own account. Today they're only in Bardcast's store; the rpg.actor sync is the one thing
  that writes a character out. Publish them, or change that page, before the script promises anything.
- **The opening question's audio** is made per player today. Before sign-in it has to be one recording
  shipped with the app.
- **The reaction in beat 4** is new. Lines are ready-written, one or two per trait, so it's quick and
  never puts words in anyone's mouth.
- **Two Lanterns.** Each campaign's tavern is called The Lantern too. Suggest: it's the same inn, and a
  campaign's tavern is your party's table in it.
- **The room needs a home template**, with a person and a door you can tap. Places already draw rooms
  from data, so it's mostly an entry and a few pieces.
- With reduced motion, the fog is a plain fade and nobody has to wait for it.

## Build order

1. **The tavern as home**, and the new landing order. Useful to everyone already here.
2. **The mist**: beats 1 to 4, with sign-in after the first answer.
3. **The Keeper's book and the stranger**: beats 6 and 7, and being recognised on the road.
