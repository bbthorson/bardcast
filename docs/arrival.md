# Arriving: the mist and the tavern

**Status: the tavern as home (build order, step 1) is built. The rest is a script to react to, 2026-12-23.** **What happens next is planned in
[`onboarding.md`](onboarding.md)**, which changes how somebody with an invite arrives, and where it ends. How someone new gets from the home
page to a character, and where everyone lands after signing in.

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
| The chapter on the home page | Hear what happens, choose, roll, and live with it |
| First answer | Hear a question, answer out loud (or type) |
| Coming out of the mist | What I say decides who my character is |
| The road | It keeps going, at my pace |
| The stranger at the door | Some things only the DM hears |
| The tavern | Where everything is |

## The script

Lines in quotes are spoken. **[Buttons]** say what they do. "You" is a blank grey figure until beat 4.

### 1. The chapter

**Built** (`docs/brand.md`, "Home"; the words are in `apps/web/src/screens/landing/demo.ts`). You see three
people resting by a fire and hide behind some rocks. They wake and head north, and you follow. The mist takes
them, and a voice asks you to leave your lantern dark. You choose, you roll, and it ends on one of two questions:

- the voice: "Who are you when nobody's watching?"
- Mara, only if you called out to the party: "What brings you down this road when nobody else will?"

| `Moment` (`demo.ts`) | What's happening | It moves on when |
|---|---|---|
| `idle_camp` | The fire, the three of them, and you | [Hide behind some rocks] |
| `break_camp`, `follow_party` | They wake; they walk and you follow | The lines run out, or [Skip] |
| `mist_roll` | Mist closes in from the edges | The voice has spoken, or [Skip] |
| `mist_turn` | Three choices | You choose |
| `roll_result` | The die, and how it went | [Answer it out loud] |
| `mist_voice`, `mist_held` | The question; your answer, kept here until you sign in (`Mist.tsx`) | You sign in |

**[Answer her out loud]** (or it) goes into the mist, which is already around you, and asks that same
question. It's then the first question of session zero, so their answer is to what they were asked.

### 2. The mist

Fog closes from the edges until the fire is a smudge. Two seconds, then stillness. (Straight from the
chapter it's already here. If it was Mara who asked, it's Mara who's out here with you.)

> *Someone is out here with you.*
>
> "Hold on. I can hear you, but I can't see you."
>
> "Who are you when nobody's watching?"

**[Answer out loud]** (the wax) · [Can't talk right now?] · and at the foot, [Been here before? Sign in] and [Back to the fire]

- The microphone is only asked for when they press to answer.
- Under the button, in plain words: "It stays on this device until you sign in."
- Typing isn't offered beside it: voice is the point, and we have none from them yet. "Can't talk right now?" says
  so, and then lets them. It's offered outright only when the microphone won't open or a recording couldn't be heard.
- Stuck? After ten seconds the voice helps: "Doesn't have to be true yet. Say the first thing."

### 3. Come closer

They've answered. The fog thins just enough to show a lantern.

> "Ha. All right. Come closer, so I know who to give this to."

If they typed it, nobody heard anything, so it's "Got it. Come closer, so I know who to give this to."

The sign-in sheet: **[Continue]** with a handle, or [Create one on Bluesky]. In plain words: "Sign in to
keep your answer, and the character it turns into."

[Answer again], or going back to the fire, throws the recording away, and says so.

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
- [That's not me] takes the trait off, and it's never read into their answers again. They can still pick it.
- One line for each thing an answer can clearly say, in `packages/domain/src/first-impression.ts`.
- If the words take more than a few seconds, they walk on, and this arrives when it's ready.

### 5. The road

Character creation as it is now: a question at a time, clothes with the class, a face with the name.
Leave whenever; it waits. Cloning their voice isn't asked about until there's an episode to make.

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

One room for everyone who's signed in. What needs them sits under the scene,
with the one lit button, on the first screen of an ordinary phone.

```
   bar                notice board          door               fire
   (your characters)  (join · host)         (your campaigns)   (the Keeper: you and settings)

                 your character, and who they know

   corner
   (whoever isn't finished yet)
```

- **The door, towards the upper right: your campaigns.** Outside is the road, with a lantern for each
  one, bright where something's waiting. With one campaign, the door goes straight there. With none,
  it's shut: "Nobody's come for you yet."
- **The Keeper, upper right by the fire: you.** Under your seal, which stays where it is. Your voice, seal,
  alerts, your data, signing out. rpg.actor is with your characters until the Keeper has the book (step 3).
- **The bar: your characters.** Whoever you came in as is in the room; the others are at the bar. It opens
  the list of them, to read a sheet or make someone new.
- **The notice board:** "Party seeking a fool or a healer" (join with a code), and a blank card (host).
- **Every spot has a written label and works from the keyboard,** and the menu stays. The room is the
  nice way round, never the only one.

## Where you land

| Who | Lands |
|---|---|
| Followed a link | Where it goes. On an invitation, [I'm new here] goes through the mist first, and the voice knows: "They're waiting for you." It doesn't name the campaign: nobody sees that until they've signed in |
| Pressed "Host a campaign" | Making one, no mist |
| Half-made character, nothing else | Back on the road, where they stopped |
| Anyone else with a character or a campaign | The Lantern |
| Signed in, with neither | The mist, already signed in, so beat 3 is skipped |
| Answered in the mist, then signed in | Out of the mist, with that answer, as someone new, even if they have a character already |

Someone still signed in never sees the mist on the way back.

## Before building

- **Holding the first answer** (built, `apps/web/src/firstAnswer.ts`). Signing in leaves the page, so the
  answer waits in the browser's own storage. It goes the moment it's sent, and one more than an hour old
  is thrown away unsent. If a browser won't keep it, we say so and ask them to sign in first.
- **The opening question's audio** is made per player, after sign-in. Before it, the question is only in
  words, until there's one recording to ship with the app.
- **Two Lanterns.** Each campaign's tavern is called The Lantern too. Suggest: it's the same inn, and a
  campaign's tavern is your party's table in it.
- With reduced motion, the fog is a plain fade and nobody has to wait for it.

## Build order

1. **The tavern as home**, and the new landing order. **Built** (`components/place/HomeRoom.tsx`,
   `arrival.ts`).
2. **The mist**: beats 1 to 4, with sign-in after the first answer. **Built** (`screens/Mist.tsx`,
   `components/Fog.tsx`, and the first question in `screens/SessionZero.tsx`).
3. **The Keeper's book and the stranger**: beats 6 and 7, and being recognised on the road.
