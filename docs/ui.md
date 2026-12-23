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
| `text` | The type scale. All margins are 0: the stack around them makes the space. |

In `apps/web`: `LoadFailed` for something that didn't load, `SrdCredit` wherever SRD material shows,
`Gate` for a page someone has to sign in to see, and `Panel` for a section of the DM console.

```tsx
<Page back={onBack} title="Join a campaign" lede="Enter the code your DM sent you.">
  <form onSubmit={submit}>
    <Sheet>
      <Field label="Invite code">
        {(control) => <input {...control} style={styles.input} value={code} onChange={(e) => setCode(e.target.value)} />}
      </Field>
      {error && <Notice tone="bad">{error}</Notice>}
      <Button type="submit" look="candle">Find campaign</Button>
    </Sheet>
  </form>
</Page>
```

## Which button

- `candle`: the one next action. One per screen, always. `candleSmall` where there's no room for it.
- `secondary`: as big as the candle, beside it or instead of it.
- `compact` (what you get if you don't say): anything else on a sheet.
- `paper`: anything else straight on the woods, where a dark green button is lost among the trees.
- `quiet`: words only. Cancel, not now.
- `danger`: deletes something. Ask twice first.
- `tiny`, `tinyQuiet`: several beside a thing in a list.
- `link`: underlined words in a sentence.
- `icon`: a drawing or a ×. It needs an `aria-label`.
- `bare`: a row, a card or a marker that can be pressed but isn't drawn as a button.

## Going somewhere

Every address is spelled in `apps/web/src/routes.ts`: `path` builds them and `placeOf` reads them. Link
with `href={path.campaign(id)}`, and don't hand a screen an `onOpenCampaign`. `App` catches plain
clicks so the page doesn't reload, and a new tab, a middle click and "copy link" work as they do
anywhere. Use `onClick` for something that *does* something, or that goes somewhere only once it's worked.

To add a page: an address in `path`, a case in `Place` and `placeOf`, and a case in `App`'s `page()`.

## What checks this

- The linter rejects a raw colour, `<button>` or `<dialog>` outside app-kit's own.
- `apps/web/src/contrast.test.ts` holds every text role and button look to 4.5:1 on felt and vellum. It
  can't see a colour a screen picks for itself, so use `on.*` for words.
