# Building a screen

What every page, dialog and form is made from. How it should *look* and *sound* is in
[`brand.md`](brand.md). The parts live in `@bardcast/app-kit` (`packages/app-kit/src`). A screen puts them
together and says what's on it; it shouldn't need to know a height, a font or a colour.

## The parts

| Part | For |
| --- | --- |
| `Page` | The column a page is set in: `back`, `aside`, `eyebrow`, `title`, `lede`, and a `width` (`phone`, `reading`, `console`). |
| `Section` | A small heading with a stack under it, on the woods or on a sheet. |
| `Sheet` | Vellum to read or act on: one job each. |
| `RowLink`, `RowText` | A row that opens something, and the same words when it doesn't. |
| `Button` | Anything you press. With `href` it's a real link. |
| `Field` | A label joined to its control, with any help. `optional` says so. |
| `Notice` | What just happened, read out by a screen reader: `good` or `bad`. Give it `sheet` when it's straight on the woods. |
| `Dialog` | Render it to open it. Escape, a click beside it, focus in and focus back are handled. |
| `QuestionSheet`, `AnswerRecorder` | Asking a player something (`packages/domain/src/questions.ts`). |

In `apps/web`: `LoadFailed` for something that didn't load, `SrdCredit` wherever SRD material shows,
`Gate` for a page someone has to sign in to see, and `Panel` for a section of the DM console.

```tsx
<Page back={onBack} title="Join a campaign" lede="Enter the code your DM sent you.">
  <form onSubmit={submit}>
    <Sheet>
      <Field label="Invite code">
        {(control) => <input {...control} className="field" value={code} onChange={(e) => setCode(e.target.value)} />}
      </Field>
      {error && <Notice tone="bad">{error}</Notice>}
      <Button type="submit" look="next">Find campaign</Button>
    </Sheet>
  </form>
</Page>
```

## The stage

`Stage` (`apps/web/src/components/Stage.tsx`) is for a screen the story plays out on: one screen, not a page.
The home page and the mist use it. Making a character and campaigns still use `Page`.

- **The bar at the top is see-through**, and opens the menu. Signed out, that's `FrontBar`, with a quiet "Sign in" at its
  right-hand end on the home page.
- **What you can do is at the very bottom** (`dock`), with the candle lowest or furthest right.
- **You're on the right, everyone else is on the left** (`Speech`), each with their name in their voice's
  colour. The world is in the middle: `Narration`, and the dice.
- **One moment at a time.** New narration comes down from above and clears away what came before it.
  Everything told is still there to read, under "the story so far".
- **Words fade out before they reach the bar or the dock**, so nothing is read through a button.
- **Whatever nobody in particular says is on smoked glass** (`smoked`): narration and dice. Never straight on the
  woods, and never on vellum, which is for people and things you hold.
- **People stand above the dock**, however tall it is (`useDock`).
- **A question is a card, and the wax to answer it is below, on its own** (`QuestionSheet`, in the
  dock). Where it's a conversation, it's a bubble, and the wax is in the `Dock`. Typing is for when they can't talk (`typing`), never
  offered beside the wax. Suggested things to do
  belong only to the chapter on the home page, which teaches the game.
- It fills the screen and stays put, clear of a phone's notch and home bar. On a screen too short to share (580px or
  less), it's an ordinary page that scrolls.

## The chat

A campaign and making a character are the same chat: `Bubble` for what's said, and `Dock` for the wax and what's over it
(`components/campaign`). Nothing in a `Dock` goes under the wax that could move it. What it explains once is a lesson
(`packages/domain/src/lessons.ts`).

A campaign's page (`screens/CampaignProgress.tsx`, `components/campaign`; the rules are in
[`table-talk.md`](table-talk.md)). It's a page that scrolls, oldest first, with its title held at the top and `TalkDock`
at the bottom.

- **It's one stream of glass bubbles** (`SaidPost`), tinted with the speaker's voice. You're on the right, as on the stage.
  Episodes are still paper. The world (`World`) is straight on the woods.
- **The wax never moves.** Who it's going to is chosen above it, and nothing goes under it.
- **The dock says what it answers and who will hear before anyone speaks**, and nothing around the wax moves while
  they're talking, or letting go would never be heard. `onBusy` says when to leave it alone.
- **Just talking is `AnswerRecorder`'s `quick`**: it's sent when they let go, with four seconds to take it back. What's asked
  of them, and secrets, they hear back first.
- Every note goes through `VoiceNote` inside `PlayThrough`. Anything else that makes a sound uses `playAlone`
  (`sound.ts`), so two things never talk at once.

## The two menus

The bar's two ends open a log each (`SidePanel`, with an `Entry` per line). **Left is where you are**: the
Lantern, your campaigns, any group you're not playing in, hosting and joining (`SideMenu`; signed out, `FrontBar`). **Right, behind your seal,
is who you are**: your character sheets, characters, voice, settings and data (`YouMenu`). Something new goes
in whichever of the two it answers. There's no right one until they've signed in.

## Whose voice

`AnswerRecorder`'s wax is in the colour of whoever is speaking, from `SpeakingAs`. The app sets it once, and a
campaign's page sets it to the character they play there. A screen doesn't have to do anything.

## Which button

- `next`: the one next action, lit like a candle. One per screen, always. `nextSmall` where there's no room for it.
- `secondary`: as big as the candle, beside it or instead of it.
- `compact` (what you get if you don't say): anything else on a sheet.
- `sheet`: anything else straight on the page, where a dark button is lost against what's behind.
- `quiet`: words only. Cancel, not now.
- `quietGround`: the same straight on the page, where dim words are lost.
- `danger`: deletes something. Ask twice first.
- `tiny`, `tinyQuiet`: several beside a thing in a list.
- `link`: underlined words in a sentence.
- `icon`: a drawing or a ×. It needs an `aria-label`.
- `bare`: a row, a card or a marker that can be pressed but isn't drawn as a button.

A button's `className` only places it (`self-start`, `mt-3`). What it looks like is its `look`, in
`packages/app-kit/base.css`. If you're about to recolour one, it needs a look of its own.

## Words, fields and surfaces in classes

These are in `packages/app-kit/base.css`:

- **Words:** `type-h1`, `type-h2`, `type-h3`, `type-lede`, `type-muted`, `type-small`, `type-meta`, `type-eyebrow`,
  `type-label`. None has a margin: the stack around them makes the space.
- **To fill in:** `field`; in the DM console `field-dense`, and `field-tall` beside it for several lines.
- **Surfaces:** `card`, `sheet` (what `Sheet` is), `well` (set into one), `chip`, `tag`. A surface of its own is
  `surface-sheet` or `surface-ground`.

Any other class wins over all of these, whatever order they're written in: `type-muted text-on` is muted words at
full strength, and `<Sheet className="gap-3">` is a tighter sheet. Two ordinary classes for the same thing don't work
like that (`gap-3 gap-4`), so choose one: `${tight ? "gap-3" : "gap-4"}`.

`style` is only for what's worked out as it runs: where somebody stands, whose colour it is.

## Going somewhere

Every address is spelled in `apps/web/src/routes.ts`: `path` builds them and `placeOf` reads them. Link
with `href={path.campaign(id)}`, and don't hand a screen an `onOpenCampaign`. `App` catches plain
clicks so the page doesn't reload, and a new tab, a middle click and "copy link" work as they do
anywhere. Use `onClick` for something that *does* something, or that goes somewhere only once it's worked.

To add a page: an address in `path`, a case in `Place` and `placeOf`, and a case in `App`'s `page()`.

## What checks this

- The linter rejects a fixed value in `style`, a raw colour, `<button>` or `<dialog>` outside app-kit's own.
- `apps/web/src/contrast.test.ts` holds every text role and button look to 4.5:1 on the ground and on a sheet. It
  can't see a colour a screen picks for itself, so use `text-on` and the rest of those for words.
- `apps/web/src/theme.test.ts` fails if code points at a colour the theme hasn't got.
