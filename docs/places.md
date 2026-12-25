# Places: the tavern, the road and the camp

**Status: decided 2026-12-22. The tavern (step 1) is built; the rest isn't.** How a campaign stays playable between chapters, and the
order to build it in. Mocked up on one canvas: character creation as a path, the tavern, and the
DM's map. What happens in dangerous places, in battle and on the path between places is
[`play.md`](play.md).

## What we decided

1. **Every campaign starts at a tavern.** It exists as soon as the campaign does, so the first
   player to join has something to do.
2. **After that, the party camps where it is.** It doesn't come back to the tavern. Between chapters
   it's wherever the last chapter left it, around a fire.
3. **The whole party travels together.** Nobody is left behind, and there's no "go without them".
4. **The DM maps the campaign, Bardcast makes it entertaining.** The DM draws or pastes the outline;
   Bardcast drafts things to do at each stop, and the DM approves them.
5. **The DM approves every moment at first.** Later they can switch on "surprise me", which lets
   small moments in without asking.
6. **Most play is on your own time.** Only a stop marked "everyone together" (a boss fight) waits
   for the group.

## The loop

```
tavern ──▶ everyone's ready ──▶ chapter ──▶ camp (or the next stop) ──▶ everyone's ready ──▶ chapter ──▶ …
```

- **Place**: somewhere the party lingers. A tavern, a camp, a castle. One is open at a time.
- **Moment**: one thing to do in a place, aimed at one player, some, or all. In any order.
- A place **closes** when the party sets out. The chapter is written from what happened there.

Most of this exists under other names. A moment a player answers out loud *is* a `Prompt`, and
`gatherRoundPrompts` already feeds a chapter every party-open question that no earlier chapter used.
So answers given at a camp reach the next chapter with no new plumbing.

## Data

`Place` is app state in the `Store`, like `Creation`. It isn't projected to a record yet.

| Field | |
|---|---|
| `campaign`, `index` | Order in the campaign, from 0. |
| `template` | Which template it's made from: `tavern` or `camp` so far. |
| `name`, `aim` | "The Lantern"; what the DM wants from it, in their words. |
| `moments` | Draft or kept, each at one of the template's spots. A kept one gets a `promptUri` when the place opens. |
| `openedAt` | When the DM opened the doors. Absent while it's being prepared. |

A place is over once a chapter written after it opened is told to the party (`placeIsOver`), so nothing
has to close it. Setting out (step 2) adds who's ready. A place nobody has touched isn't stored: it's
described from the campaign, so existing campaigns need no migration.

## Templates

A place is made from a **template**, which is plain data in `packages/domain/src/place.ts`:

- a `setting` (`indoor`, `outdoor`) for what's behind everything;
- `pieces`: furniture from a shared box (`bar`, `table`, `hearth`, `tent`, …), each with where it stands;
- `spots`: where a moment can happen, what's there (for the writer), and where a character stands to do it;
- `standing`: where the party waits.

The room, the DM's list and the writer all read the template, so **a new place is a new entry in
`PLACE_TEMPLATES`**, not a new screen. A new kind of furniture is a `PieceKind` and its drawing in
`apps/web/src/components/place/pieces.tsx`; the typecheck fails until both exist. Tests keep every
template inside the scene, with room to tap each spot.

Rules:

- **Drafts stay on the place, never in `prompts`.** Members can list a campaign's prompts, so a draft
  stored there would show players what the DM hasn't approved. Only the DM is sent drafts.
- **A moment becomes a prompt only through `publishPrompt`**, so spaces, whispers and `heardBy` keep
  working as they do now.
- **`heardBy` is set per moment and shown before recording.** Only `party` moments reach a chapter.
  A secret told to the man in green stays with the DM.

## Setting out: two gates

1. **Everyone said they're ready.** Each player, from the door or the edge of the camp.
2. **Bardcast knows them well enough.** The existing readiness gate (traits, behavior, voice).

A player who says they're ready while gate 2 is short gets one more thing to do. This makes the
tavern the natural place to reach readiness: today a DM has to notice the gap and write a question
for it.

**Complete parties must be enforced on the server.** `POST …/chapters` takes `characterIds` from the
client and only checks that each one is at the table, so leaving someone out currently passes. The
server should use everyone in `campaign.party`, and refuse if someone hasn't brought a character.

**A quiet player now stops the campaign**, so the DM needs a way through that isn't leaving them
behind:

- A nudge, sent to the players the place is waiting on.
- A way for a player to leave the table, or the DM to give up their seat. **Built**
  ([`campaign-recordings.md`](campaign-recordings.md), "Decision 2"). Once they've left, the party is complete without them. What they recorded stays theirs, and the
  action log keeps what their character did.

## Build order

Each slice ships on its own.

### 1. The tavern

The smallest version that changes how it feels to play.

- `Place` in `@bardcast/domain`, the `Store` port and all three adapters (in-memory, D1, Postgres).
- Creating a campaign creates its tavern. An existing campaign gets one the next time its DM opens it,
  as a camp if it already has chapters.
- `use-cases/places.ts`: draft moments, keep, change, swap, open. Drafting reuses `suggestPrompts`
  (readiness gaps plus `NarrativeWriter` ideas), extended to take the place and the DM's `aim`. If
  the writer can't be reached, each player still gets one from `MOMENT_LIBRARY`
  (`packages/domain/src/moments.ts`): ready-written moments, by what they draw out and where they fit.
- Every player gets at least one moment of their own before the DM can open the doors.
- **One alert when the doors open.** `publishPrompt` alerts players on each call, so five moments
  would be five notifications.
- DM console: the approval list. Web app: the room, with a marker for each moment.
- Spoken moments only, with a written note if the player likes. Typing instead waits on Antiphony, whose
  replies are recordings. No dice, no letter.

**Done when** a real table has answered at least one moment each, and the DM wrote none of them from
scratch.

### 2. Setting out together

- "I'm ready" for players, who's still to come for the DM, and the nudge.
- Both gates checked on the server, for the whole party.
- Built: leaving a table, and the DM giving up a seat.

### 3. Camp

Built with the tavern: the camp template, and the DM getting an empty camp to fill once a chapter is
told. Still to do:

- When a chapter is released to the party, a camp opens where it ended, with moments drafted from
  what just happened.
- The camp is `preparing` until the DM approves. The chapter doesn't wait for that.
- "Surprise me", per campaign and off by default. It never covers secrets or anything with a roll.

### 4. The map

- Stops, in order, with forks. Each plays as a place to linger, a moment on the road, a fork, or
  everyone together.
- Paste notes and get stops back, for the DM to correct.
- Players see where they've been and where they are, never what's ahead.

### 5. More to do

- Choices and rolls: planned in [`play.md`](play.md), "Rolling".
- Questions players leave for each other: planned as posts on the path ([`play.md`](play.md)). Only the DM can ask today.
- Overhearing a snippet of a friend's `party` moment.
- Character creation as the path, ending at the tavern door.

## Open questions

1. **Notes a DM pastes in.** `story-engine.md` §1 keeps world and quest lore staff-written in v1, to
   avoid licensing trouble. Pasted notes change that. Proposed: allow them, private to the
   campaign, and decide again before chapters can be shared publicly.
2. **Giving up a seat.** Can the DM do it alone, or only after the player has been quiet for a
   while? Proposed: after a nudge and seven days.
3. **Someone new, mid-campaign.** Proposed: they arrive at the next camp, with a moment of their own.
4. **Player questions and the DM.** Proposed: they go straight through, and the DM can see them all.
