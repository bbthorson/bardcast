# Bardcast brand: Felt & Vellum

**Status: current** (September 2026). This supersedes the July 2026 "Tavern Table" direction, which
was a placeholder. The direction was worked out in Claude Design (mobile home, character sheet,
campaign progress). This doc explains the choices and how to use them. Tokens, the generative marks,
and the assets are in [`packages/brand`](../packages/brand).

## The idea

The app is the game table. It combines three things: a tavern, a tabletop RPG, and the players' own
voices.

- **Felt is the table.** Navigation, the party, and ambient state sit on a dark felt ground.
- **Vellum is what you hold.** Anything you'd pick up at the table (a character sheet, an episode, a
  prompt card) is paper laid on the felt, with ink-coloured text.
- **One candle per screen.** Candle amber marks the single next action. Nothing else uses it.
- **Voices carry colour.** Colour on a screen means a person is speaking or is being described.
- **Loose, not tidy.** Things on a table get set down, not lined up. The paper under a card sits 1–2°
  off, seals overlap, dice land crooked, and the trail is drawn by hand. Text and buttons
  always stay straight: only the paper behind them tilts (`CrookedCard` in `apps/web/src/ui.tsx`).

## Palette

| Token | Hex | Role |
| --- | --- | --- |
| `felt` | `#111A16` | Page ground. |
| `feltRaised` | `#18231E` | Cards on felt. |
| `feltLine` | `#26352E` | Dividers, tracks, alternative buttons. |
| `feltWorn` | `#4A5C53` | The trail ahead; a chapter being gathered. |
| `chalk` | `#ECE7DB` | Text on felt; the DM; chalk handwriting. |
| `chalkDim` | `#A2AA9E` | Secondary text on felt. |
| `vellum` | `#EFE8D8` | Sheets, episodes. |
| `ink` / `inkDim` | `#1E1A15` / `#605849` | Text on vellum. |
| `pencil` | `#5A554C` | The DM's handwriting on vellum. |
| `candle` | `#EBAA4C` | **The one next action. Nothing else.** |
| `hearth` | `#C4543F` | Recording, danger, a failed roll (`hearthSoft` `#E4826E` as text on felt). |
| `moss` | `#8DBE7A` | Ready; a natural 20. |

**Voice colours** all use oklch lightness 0.76 and chroma 0.11, so no voice looks louder than another.
Only the hue changes. On vellum they drop to 0.52 / 0.12 (`voiceColor(hue, "vellum")`). There are
eight hues, one per player, so a party can have up to eight players: 35, 80, 130, 180, 220, 250, 290,
320.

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
  (`texture.felt`, `texture.vellum`, or the `.bc-felt` and `.bc-vellum` classes). Character sheets
  have a torn top edge (`tornEdge(seed)`).
- **Stains.** Allow at most one per screen, placed where nobody is reading: an ale ring on felt, a cup
  ring on sheets, blood where the story turns dangerous (`ringStain`, `splatter`).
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

- Use it as an avatar at 24–40px and as a hero at 100px and up.
- Place seals by hand: overlapping, a few degrees off-axis, never in a tidy grid.
- **The logo is a bone seal** (`seal("bardcast", { bone: true, bars: 24 })`), tilted slightly, next to
  the lowercase wordmark set in Young Serif. `assets/seal-mark.svg` and `assets/app-icon.svg` are
  generated from that call.

## Home: a night at the table

The signed-out home page (`apps/web/src/screens/Landing.tsx`, from Claude Design "Bardcast Home v4")
is one night and day at the table, read bottom-up. You land at the hearth on Thursday at 8pm and
scroll up through the week's loop as six vellum cards, while the sky turns over from night through a
vellum-pale day and back. The party's voices rise from the fire as strands (the DM in bone, each
player in their voice hue) and gather into an empty seal at the top: "Who will you play?"

- The sky, sun, moon, fire and strand colours are illustration colours in `scene` (`packages/brand/src/scene.ts`),
  not UI tokens. Only the flame is used anywhere else (the fire in places, below).
- The candle still lights once: "Start playing" sits in the hero and at the open seat, and rides in
  the bottom bar only while neither is on screen.
- Motion (flicker, smoke, embers, cards easing in) switches off under `prefers-reduced-motion`.

## Places: the tavern and the camp

- Drawn from templates (`docs/places.md`) in the colours of `placeScene` (`packages/brand/src/scene.ts`).
  Like the home page's, these are illustration colours: no interface element uses them.
- People are pixel figures with a cut-paper edge: palest round you, dimmer round your party, darkest
  round strangers.
- Markers are vellum hexagons. The one you're at is ink, and an answered one is felt with a moss tick.
  None is a candle: that stays on the answer button.
- With reduced motion, your character arrives without walking and the fire holds still.

## Components

- **Recorder.** Recording uses hearth red. The waveform draws in the speaker's voice colour as they
  talk. It has three states: ready (moss), learning (chalk dim), and needs voice (hearth soft).
- **Episode player.** Each bar of the waveform is tinted by whoever is speaking at that moment, so you
  can scrub to your own lines (`episodeWaveform`). The part already played is full ink; the part
  ahead is at 35%.
- **Journey.** Chapters are Roman numerals on one vertical, hand-drawn trail. Stops are chalk when a
  chapter is told, worn felt while it is gathering, and dark once sealed. Story beats hang off each
  stop as dots in the colour of the character they happened to. The roll that decided a beat sits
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
