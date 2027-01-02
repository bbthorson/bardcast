# Bardcast brand: Felt & Vellum

**Status: current** (September 2026). This supersedes the July 2026 "Tavern Table" direction, which
was a placeholder. The direction was worked out in Claude Design (mobile home, character sheet,
campaign progress). This doc explains the choices and how to use them. Tokens, the generative marks,
and the assets are in [`packages/brand`](../packages/brand).

## The idea

The app is the game table. It combines three things: a tavern, a tabletop RPG, and the players' own
voices.

- **Felt is the table.** Passing messages are dark felt. The page itself is set in the woods
  at night (see "Every page is in the woods").
- **The menus are logs.** Parchment torn down the side that faces the page, a ruled line per place or
  person, and a pencilled "Your turn." where one is waiting on you.
- **Vellum is what you hold.** Anything you'd pick up at the table (a character sheet, an episode, a
  prompt card) is paper laid on the felt, with ink-coloured text.
- **One candle per screen.** Candle amber marks the single next action. Nothing else uses it.
- **Voices carry colour.** Colour on a screen means a person is speaking or is being described.
- **Loose, not tidy.** Small things get set down, not lined up: seals overlap, dice land crooked, and the
  DM's handwriting slopes. Cards never tilt. They lie straight, with everything on them (`Sheet` in
  `apps/web/src/ui.tsx`), because a slanted card distracts from what it says.

## Palette

Each is named for what it's for, not what it looks like, so the story can go somewhere else and look like it
([`lands.md`](lands.md)). These values are Forest's, and Bardcast's own. The last column is what we call it when talking
about the look.

| Name | Hex | For | Here it's |
| --- | --- | --- | --- |
| `ground` | `#111A16` | The page. | Felt |
| `ground-raised` | `#18231E` | Cards on it. | |
| `ground-line` | `#26352E` | Dividers, tracks, alternative buttons. | |
| `ground-faint` | `#4A5C53` | What's barely there: a hint in a field, the edge of what you said in the chat. | |
| `behind` | `#0B110E` | The dark over a page behind a dialog, and round words on a picture. | |
| `words` / `words-dim` | `#ECE7DB` / `#A2AA9E` | Words on the ground. The DM, and their handwriting there. | Chalk |
| `sheet` | `#EFE8D8` | Sheets, episodes. `sheet-raised` is set into one, and `sheet-line` divides it. | Vellum |
| `sheet-words` / `sheet-words-dim` | `#1E1A15` / `#605849` | Words on a sheet. | Ink |
| `sheet-hand` | `#5A554C` | The DM's handwriting on a sheet. | Pencil |
| `next` | `#EBAA4C` | **The one next action. Nothing else.** `next-words` are the words on it. | The candle |
| `alert` | `#C4543F` | Recording, danger. As words: `bad` `#E4826E` on the ground, `sheet-bad` `#A8432F` on a sheet. | Hearth red |
| `good` | `#8DBE7A` | Ready; a natural 20. As words on a sheet: `sheet-good` `#46683A`. | Moss |

**Voice colours** all use oklch lightness 0.76 and chroma 0.11, so no voice looks louder than another.
Only the hue changes. On a sheet they drop to 0.52 / 0.12 (`voiceColor(hue, "sheet")`). There are
eight hues, one per player, so a party can have up to eight players: 35, 80, 130, 180, 220, 250, 290,
320.

**Things are drawn for what they're on.** Words, lines and fields use `text-on`, `text-on-dim`, `border-on-line`,
`bg-on-well`, `text-on-good` and `text-on-bad`. `surface-sheet` sets them, and the ground is what
you get otherwise. So a component is written once and reads on either; don't pass it a colour to suit
where it's going. `Sheet` (`@bardcast/app-kit`) already does this.

**The app is written in Tailwind classes**, from [`theme.css`](../packages/brand/theme.css): `bg-ground`, `text-on-dim`,
`font-display`, `text-h2`, `rounded-card`, `surface-sheet`, `bevel-16`. Tailwind's own colours, faces and sizes are
cleared, so a class can only name one of ours. `p-3` is 12px: one step is 4px. Whatever is worked out as it runs (a voice's hue, where
somebody stands) stays inline. `color` in `src/index.ts` is for what's drawn in code, and points at
the same values: only `theme.css` says what a colour is.

**No raw colours in an app.** The linter rejects any hex, `rgb()`, `hsl()` or `oklch()` under
`apps/*/src`, and any size made up in a class (`p-[13px]`). Shadows come from `shadow`, see-through washes from `wash`, and pictures from the paint
boxes in `scene.ts`. If nothing fits, add it to `@bardcast/brand` with a name that says what it's for.

## Type

| Face | Role | Sizes |
| --- | --- | --- |
| Young Serif | Display: chapter titles, character names, prompts, drives, quotes. Anything spoken in the story. | 22–44 |
| Figtree | UI: buttons, body copy, labels. Friendly and quiet. | 13–17 (17 body on mobile, never below 13) |
| DM Mono | Data: dice, durations, readiness, handles, eyebrows. Lowercase. | 11–13 |
| Kalam | The DM's hand: margin notes, asides, warnings. Chalk on felt, pencil on vellum. Never more than a line. | 18–20 |

Apps load all four from Google Fonts in `index.html`.

## Shape and texture

- **Dice shapes.** Buttons are shaped like the side of a d6, with bevelled ends (`shape.bevel(16)` at
  56px tall, `shape.bevel(13)` at 44px). Play keys, record keys, chapter stops and thrown dice are
  hexagons (`shape.hex`). Surfaces are near-square: 6px corners on cards, 3–4px on chips.
- **Texture** is pure CSS. Felt is a two-layer dot weave at 9px. Vellum is a fine 5px grain
  (the `surface-ground` and `surface-sheet` classes). Character sheets
  have a torn top edge (`tornEdge(seed)`).
- **Stains.** Allow at most one per screen, placed where nobody is reading: an ale ring on felt, a cup
  ring on sheets (`ringStain`).
- **Spacing** runs on 4s, with a 24px page gutter on mobile.

## Voice seals (the mark)

Each player's seal is a disc of wax pressed with their own voice. The imprint faces inward: spokes
start at the rim and reach toward the centre. Spoke lengths are how loud each moment of a short
recording was (`packages/domain/src/seal-imprint.ts`), worked out on the player's device. It is
pressed by their first answer to the whole party, or under You, where they can press a new one.
Until then the spokes are seeded from their DID. Never press a seal from anything said in private,
and never from a voiceprint: everyone at the table sees it. The wax's outline is always the
player's own, and its colour is their voice hue at that table, at lower lightness. The DM always
presses in bone.

- **The microphone is wax** (`WaxKey`), in the colour you have there, blank until you talk. Hold it and let go
  when you're done, or tap to start and tap to stop. Your voice cuts the seal as you speak, once round every seven
  seconds, so every answer makes a different one. The ring round it is the candle, then the time you've used.
- **An answer's seal stays on the screen it was made on.** It isn't saved or sent, so it's fine for answers only
  the DM hears. The seal people know you by is still the one above.
- Use it as an avatar at 24–40px and as a hero at 100px and up.
- Place seals by hand: overlapping, a few degrees off-axis, never in a tidy grid.
- **The logo is a bone seal** (`seal("bardcast", { bone: true, bars: 24 })`), tilted slightly, next to
  the lowercase wordmark set in Young Serif. `assets/seal-mark.svg` and `assets/app-icon.svg` are
  generated from that call.

## Home: a chapter you can play

The signed-out home page (`apps/web/src/screens/Landing.tsx`, with its parts in `screens/landing/`)
gives you a turn before it asks you for anything. Three people are resting by a fire up the road, and you
hide behind some rocks. They wake and head north, you follow, the mist takes them, a voice speaks to you
alone, and you choose what to do. A real d20 decides how it goes. However it
goes, it ends on a question about you, and answering that out loud is how your character begins
(`docs/arrival.md`).

- **The chapter is data** (`screens/landing/demo.ts`): lines, choices, rolls and endings. Every ending
  finishes on one of the `OPENERS` in `@bardcast/domain`, and the mist asks that same question.
- **One line and one thing to do.** The first screen says what you can see and offers "Hide behind some rocks".
  How long a turn takes, and what Bardcast makes of it, waits until you've rolled.
- **You're never one of the party.** You stand apart from them by the fire and well behind them on the road.
- **The voice in the mist asks the question**, unless you called out to the party. Then it's Mara.
- **The day is a sliver of sky along the top** (`components/Daylight.tsx`), with the moon or the sun at the story's
  hour. It isn't a progress bar: no marks, no labels. The mist rolls in from the edges, over it, and you lose
  track of time. Nothing says so.
- **It asks no server for anything.** Nothing is generated and nothing is sent or kept.
- **It works without sound.** Every word is on the page. With no recording the words go by at reading
  pace, and nothing offers to play. `docs/home-recordings.md` says what to record.
- **The dice are real.** Setbacks happen, nobody dies of one, and "Try another choice" is always there.
- **There's no box to type in.** We'd have to ignore what people wrote. Their own words come next, where
  they count.
- **It's laid out as a stage** (`docs/ui.md`): you on the right, others on the left, the world between.
- **The DM's way in** is "Host a campaign", in the menu, with a line saying what a DM does.
- The candle lights for hiding, then for answering. While you're choosing, nothing is lit. "Skip" is quiet, and only
  comes once the walk has gone on for about six seconds.
- With reduced motion there's no walk: the fire fades straight to the mist and it's your turn. What was said on the way
  is in "the story so far".

### Signing in through the smoke

When a sign-in is really leaving for the player's provider, smoke fills the screen and a blank figure
walks into it. They come back to a page already full of smoke, and it clears on (`arrival.ts`):

1. the page they were on, if they followed a link;
2. The Lantern, if they have a character or a campaign;
3. the character they were halfway through making, if that's all they have;
4. the mist, at the start of the walk to the tavern, if they have nothing yet (`docs/arrival.md`).

Someone who answered the first question before signing in comes out of the mist with that answer.

It takes about a second each way, never waits more than four for a slow page, and is a plain fade with
reduced motion. A mistyped handle stays in the dialog and never sees it.

## Every page is in the woods

Once you're signed in, every page is set in the same woods as the walk to the tavern
(`WoodsBackdrop` in `apps/web/src/lands/forest.tsx`), so nothing after it feels like a different app. That goes
for the DM console too: each job there is one sheet of vellum. The buttons, the logo and the page
reset (`base.css`) come from `app-kit` as well, so pages can't drift apart.

- The woods stay put and the page moves over them. Headings are chalk, straight on the trees; anything
  to read or act on is vellum. Never set more than a few lines of text on the trees.
- **Home is The Lantern** (`components/place/HomeRoom.tsx`, `docs/arrival.md`). The party of the campaign that
  needs you is in the room, looking as they do on that campaign's page. The bar is your characters, the
  board joins or hosts, the door is your campaigns, and the Keeper by the fire is you and your settings.
  What's waiting on you is under it, and the menu goes everywhere the room does.
- **A campaign is a group chat** (`docs/table-talk.md`): the oldest at the top, the newest at the bottom where
  you talk.

## Places: the tavern and the camp

- Drawn from templates (`docs/places.md`) in the colours of `placeScene` (`packages/brand/src/scene.ts`).
  Like the home page's, these are illustration colours: no interface element uses them.
- People are pixel figures with a cut-paper edge: palest round you, dimmer round your party, darkest
  round strangers.
- Markers are vellum hexagons. The one you're at is ink, and an answered one is felt with a moss tick.
  None is a candle: that stays on the answer button.
- With reduced motion, your character arrives without walking and the fire holds still.

## Components

Pages, sheets, buttons, fields and dialogs, and which to use when, are in [`ui.md`](ui.md). These are the
ones with a look of their own:

- **Recorder.** The wax you hold to speak (above). The time used is in hearth red.
- **Episode player.** Each bar of the waveform is tinted by whoever is speaking at that moment, so you
  can scrub to your own lines (`episodeWaveform`). The part already played is full ink; the part
  ahead is at 35%.
- **Chapters** drop into the campaign's chat, each on its own sheet with its Roman numeral on a chalk hexagon over the
  top. Story beats are
  listed on the sheet as dots in the colour of the character they happened to. The roll that decided a beat sits
  beside it as a thrown die: hearth for a failure, chalk for a success, moss for a natural 20.

## Voice and copy

### Who's talking

Bardcast talks like **the friend who runs the game**. They're warm and a little wry, they love the
group, and they've already planned something terrible for Thursday. They aren't an epic movie
trailer, and they aren't a SaaS onboarding flow. Imagine someone leaning across the table and saying
"you're going to want to hear this."

The best lines on the home page already sound like this, and they're the tone reference for
everything else:

- *"The green stranger has lifted his own head from the floor. It is looking at you. What do you say?"*
- *"Cadoc, I'm so sorry about that 3."*

### Canonical lines

They're exported from `@bardcast/brand` as `voice`:

- **Tagline:** "Answer tonight. Wake up in the story."
- **Call to action:** "Start playing"
- **The DM's way in:** "Host a campaign"
- **Prompt:** "The DM has a question for Gawain." → "Answer as Gawain"
- **Chapter release:** "Chapter Four is told — 22 minutes, all five of you."

### Rules of thumb

1. **Tell a story instead of listing features.** Name a time, a place, a person. "From bed at half
   past midnight is fine" beats "Record short audio replies."
2. **Be specific.** The green stranger, Cadoc's 3, twenty-two minutes. If a line would work for any
   product, rewrite it.
3. **Keep something at stake.** The dice are honest and the DM is plotting. A choice should cost
   something, and the copy should know it.
4. **Tease, and stay kind.** Friends give each other a hard time. The joke is always on the dice,
   the DM, or the story, never on the player.
5. **Don't show the machine.** Talk about what the player gets, not how we make it: say "how you say
   it becomes how they sound", not "trains a voice model". (Consent and privacy copy is the
   exception. It stays plain and literal, as in `VoiceClone.tsx`.)
6. **Address the character, not the account.** "Answer as Gawain", not "Submit reply".
7. **Say what happened in the story.** "Chapter Two is told", not "Generation complete".
8. **Write short.** Use second person, present tense, and short sentences that end on the strong
   word. Read it out loud: it's a podcast, after all.

9. **Clear before charming.** On a working screen, a button says what it does ("Try again", "Send
   question", "Join as Wren"), and loading, errors and settings are plain. Save the voice for
   headlines, the home page and the story itself. If a line needs a second read, rewrite it.
10. **Say "campaign".** "Table" is fine as colour in a headline, not as the name of a thing to open.

### Avoid

- Fantasy clichés: *epic*, *embark*, *adventure awaits*, *realm*, *ye olde*, thee and thou.
- Tech words in player-facing copy: *AI-powered*, *generate*, *model*, *seamless*, *platform*.
- Exclamation marks. The DM doesn't need them.

### Before and after

| Flat | At the table |
| --- | --- |
| A question lands on your phone, addressed to your character. | The DM has a question for Gawain. |
| Every reply fills in your sheet and builds your profile. | The more you answer, the better we know them. |
| Your answers and rolls decide the next scene. | They heard everything you said. It will come up. |
| Bring a character. | Bring a character you love, or just a name and a bad idea. |
