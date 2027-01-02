# Lands: the chat looks like where the party is

**Status: step 1 is built (2027-01-02). The rest is a plan.** What's under "Agreed" came from talking it through. Everything marked *proposed* is still to agree.

A campaign's page looks like a forest at night, wherever its story is. This gives the story three lands, **Forest**, **Caves** and **Seas**, and
the page looks like whichever one the party is in. When they set out from the woods and reach the coast, everyone sees it.

In the code it's a **land**. "World" already means the narrator's lines in the chat (`World`), and the story's own world.

## Agreed

1. **The same layout, in different dressing.** Everything is in the same spot and works the same way in every land.
2. **Three lands:** Forest, Caves (and mining), Seas (islands and shores).
3. **The look follows the party.** One campaign can pass through all three.
4. **Caves comes before Seas,** which can wait. Seas isn't always daytime, and a land that can be light or dark is more to build.
5. **The same typefaces everywhere.** Four are loaded already, and each has a job.
6. **Your mark stays wax in every land,** for now.

## What a land changes, and what it can't

| A land brings | The same everywhere |
|---|---|
| Colours, textures and shapes | Where everything is |
| What's behind the chat, and what goes by on the path | What you can do, and how |
| | Your mark and the talk button: wax, in the shape your voice made and your colour |
| The places it has, and what they're furnished with | The places every land has: The Lantern, and a camp |
| The story's own lines, like the ones offered on the path | Plain words for anything that matters: who can hear you, leaving, deleting, and what went wrong |
| A few words for the episode's writer about where they are | One next action on a screen, and words that are easy to read |

## The three

These are starting points for the drawing, not decisions.

| | Forest | Caves | Seas |
|---|---|---|---|
| **Feels like** | Today's look: pines at night, felt, candlelight | Close and dark: rock, ore seams, lamplight | Open: water, sand, weather, a big sky, by day or by night |
| **The path** | A road through the trees | A tunnel, or a mine track | A crossing by boat, or a walk along the shore |
| **Places** | A ruin, a crossroads | A mine head, a deep lake, a forge | A harbour, a ship's deck, a wreck |

Forest is what every campaign already has, so none of them changes until its DM goes somewhere else.

## Where it applies

- **Inside a campaign:** the chat, its dialogs, its places, its episodes and its character pages, and the bar above them.
- **Not the rest.** The Lantern, groups, your own characters and settings stay Bardcast's, and so does the DM's console until it goes.
- **Everyone in a campaign sees the same land at once.** It isn't a setting of your own.
- **All of the chat is in the land they're in now,** what was said earlier too. Changing as you scroll would make the same message look different
  on two days. Each "The party reached…" line stays, so you can see where they've been.

## Moving

- **The DM chooses where a campaign starts** when they make it. It's Forest unless they say.
- **After that, each place has a land.** When the DM prepares the next one they choose where it is, which to begin with is the land they're already in. Opening it
  is arriving, and the path afterwards is in that land too.
- **So which land they're in is worked out, not stored:** the last opened place's, or else where the campaign started. There's no second switch
  for the DM to forget, and nothing to get out of step.
- **Players aren't told what's coming.** The server sends only the land they're in. Until the place opens, the next one is the DM's, like everything
  else about it.
- **Arriving is a moment.** The old land fades, the new one comes up behind the chat, and the story says it: "The party reached the old mine head."
  About a second, only if it's a different land, and a plain change with reduced motion. Nobody's recording is interrupted: if you're talking, it waits
  until you're done.
- **When a campaign ends** it stays in the land it ended in.

Proposed: **a DM can change land without opening a place,** for a story that stays on the path. It would be a place with nothing to do in it, so it
needs nothing new kept. Left out until somebody wants it.

## How it's made

- **A land is data,** like places and moments: an entry in `LANDS`. Adding one makes the typecheck and tests ask for everything it needs.
- **What it means is in `@bardcast/domain`:** its name, its places, its lines for the path, and what the writer is told. The server needs all of those.
- **What it looks like is in `@bardcast/brand`:** its colours, textures and paint boxes.
- **Drawings are in the app,** loaded only when a campaign is in that land.
- **Screens never ask which land it is.** They ask for "the ground" or "what's going by", and get this land's. If a screen has to check, something is missing
  from the pack.

**Colours have names that say what they're for** ([`brand.md`](brand.md), "Palette"). They were `felt`, `vellum`, `candle` and `chalk`, but there's no felt in a mine, and by
the sea in daylight "chalk on felt" could be dark words on sand. Now they're `ground`, `sheet`, `next` and `words`. "Felt & Vellum" is still the name
of Bardcast's own look, which Forest shares.

Four things to watch:

- **Colours are only in `theme.css`.** A land sets its own there, on the whole page (`<html>`), since the see-through ones are mixed from the others. What's drawn in
  code points at the same variables, so it follows. The paint for pictures (`forestScene`) is each land's own.
- **Some furniture is Forest's.** The tavern's doorway shows trees. Where The Lantern can stand at the edge of any land, that view is the land's.
- **The woods are outside the page.** `App.tsx` draws the backdrop and the top bar around every screen, so `App` is what says which land it is (`InLand`). The
  browser's own bar (`theme-color`) needs telling too.
- **An installed app can be older than the server.** One that's sent a land it doesn't know shows Forest.

## In this order

Each step ships by itself.

1. **Names, and Forest as the first land. Built.** Colours and shared parts are renamed by purpose, and today's look becomes a pack: its words in `LANDS`, its
   colours in `theme.css`, its drawings in `apps/web/src/lands`. **Nothing looks any
   different.** This comes before The Lantern is redrawn, so the new screens start out this way.
2. **The campaign page: what's happening apart from how it's drawn.** `CampaignProgress.tsx` does both, in about 650 lines. It's part of the DM's tools moving into
   the chat ([`group-chat.md`](group-chat.md), step 3), because that page is rewritten then anyway. The recorder too: `AnswerRecorder` both records and
   draws itself. Takes already has these apart (`useTakeRecorder`, and `Deck` on top of it), and is worth copying.
3. **Caves, and moving.** The land on each place and where a campaign starts, arriving, and the second pack. Caves is as dark as Forest, so it's mostly drawing and
   words, and the new part is the moving.
4. **Seas, when we want it.** First decide how it goes between day and night. Everything now assumes light words on a dark ground, so a daytime sea is the
   first real test of that. At night it would be no harder than Caves.

Step 3 doesn't need step 2. If the chat's rewrite is a long way off, Caves can come first, with a little more to change twice.

## How we'll know it works

- **Step 1:** pictures of every screen before and after are the same. They were: 68 screens, old and new side by side on the same data, with no pixel more than 2 steps in 255 apart.
- **In every land:** the contrast tests that run on today's colours pass, all eight voice colours can be told apart and read, and
  each screen has one next action.
- **Nothing is missing:** each land has every colour, line and drawing, checked by the types and a test.
- **Nobody's told early:** a player asking for a campaign whose next place is in another land sees nothing of it until it opens.
- **With test users, in a browser:** a party goes from Forest to Caves with two phones open. Both change, and the one that's recording finishes first.
- **Done when** somebody can tell where the party is from a glance at the chat, and nobody has to learn anything again when it changes.

## Later

- **More lands,** once these three have shown what a pack needs.
- **Lands DMs make themselves.** Colours and lines would be easy to offer. Drawings wouldn't.
- **Marks made of something else:** stamped metal in Caves, carved shell in Seas. The shape would stay, because people know each other by it.
- **Sound:** surf, dripping, wind in the trees, under an episode or while you're on the path.

## To agree

**What decides whether it's day or night by the sea?** The DM, the story or the real time of day. Only needed before Seas.
