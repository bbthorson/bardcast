# CLAUDE.md — Bardcast

Shared rules for every Phonic Factory repo: [engineering standard](https://github.com/phonicfactory/.github/blob/main/FACTORY.md) and [philosophy](https://github.com/phonicfactory/.github/blob/main/PHILOSOPHY.md). Where they disagree with this file, this file wins.

Orientation for an agent or contributor working in this repo. Read this before changing anything.

## What this is

Bardcast generates an ongoing **RPG actual-play podcast** from a group of friends. Players make
their characters out loud (a voice-driven session zero) and own them; they bring a character to a
campaign, where it takes a **seat**. A Dungeon Master prompts the players; players answer in recorded
audio; those answers build the character's signal at that table (traits, behavioral model, voice
clone). When the party has enough signal, Bardcast writes a narrative **chapter** and renders it in
the players' **cloned voices**, then suggests the DM new prompts. See `docs/character-creation.md`.

## The three roles this product plays

1. **Antiphony consumer.** Audio prompts and asynchronous audio replies are NOT ours — they belong
   to [`Antiphony`](https://docs.antiphony.dev) (`/api/v1/*` Hono API). We reach it only
   through `packages/antiphony-client` behind the `AntiphonyGateway` port. Do not reimplement call/response.
2. **World/narrative engine.** Campaign lore + character state → chapter. This is the new value.
3. **AT-Protocol identity layer.** Characters are keyed on the player's **DID** so a character is
   portable across campaigns. AT-Proto OAuth is OUR job — Antiphony is a headless engine and does not handle user OAuth.

## Load-bearing principles

Inherited from [`universe-starter-kit/protocol/ARCHITECTURE.md`](https://github.com/bbthorson/universe-starter-kit/blob/main/protocol/ARCHITECTURE.md).
First proven in `supper_club_secrets`, now maintained in the public **universe-starter-kit**
(state-drives-records = §2, identity = §7, fantasy time = §8, NSID discipline = §5). Cite the
kit, not the private repo.

- **State drives the derived record layer, never the reverse.** Campaign/character state is the source
  of truth; AT-Proto records in `lexicons/` shapes are a *projection*. If state changes, records
  regenerate. Never edit a record to "fix" state.
- **DID is the durable identity key.** Local stable IDs (`char.*`, `campaign.*`) map to DIDs. A
  character's profile, behavior model, and voice reference hang off the player's DID, not a
  campaign-local row. So does the **character sheet**: the player owns it. A campaign holds a
  **seat** branched from it (reset to the table's starting level), so mechanics can differ between
  concurrent campaigns without anyone's own sheet changing. See `docs/character-model.md` and
  `docs/character-creation.md`.
- **Some records are never edited.** A character sheet is a chain of immutable versions (each new one
  points at the last with `prev`), and a campaign's action log is append-only; hit points,
  conditions and items at a table are derived by replaying it. AT Protocol repos don't keep record
  history, so these chains are the history. Write sheets only through
  `services/orchestrator/src/use-cases/sheets.ts` and actions only through `use-cases/actions.ts`.
- **A player's own account is public, except their private space there.** Characters are copied there only
  after their player says yes (`use-cases/publish-character.ts`, the one place that writes public records).
  Never put anything public there that came from a campaign, a recording or a voice clone.
- **Every recording goes into a space.** A space is who may hear something: never put anything in one that somebody it's for
  mayn't hear. What's said in a campaign is saved in its speaker's own account, in a space the DM's account owns
  (`use-cases/campaign-space.ts`; who may use one is `whoMayUse`, kept at Bouncer): the campaign's (`campaign.space`) for the DM's questions and the answers everyone
  hears, or a player's private one (`privateSpace`) for secrets and what only the DM hears. The party hears through
  Bardcast, so Bardcast checks who may hear what. If an account can't, it goes to Antiphony under the same rule:
  `campaignSpace(campaignId)`, or `whisperAtAntiphony(svc, campaignId, did)`. What's private never falls back to the campaign's space.
  Ask with `publishPrompt`; read answers with `repliesFrom` or `repliesTo`, never `listReplies` alone. A player's creation recordings go in a private space in
  their own account (`use-cases/own-space.ts`), or in `creationSpace(svc, did)` at Antiphony if their account can't
  take them; the narrator's questions are always there. What somebody says at the fire an invite opens on goes in the group's own space at Antiphony
  (`fireSpace`, `use-cases/fire.ts`), and only Bardcast plays it. Antiphony keeps a copy of the ones in accounts, so
  delete from both, with `removeFromAccount`. Never post audio flat. Audio in a space plays only from
  signed links that expire within the hour: read one when you need it, never store it.
- **When a player leaves, the table stops hearing them** (`use-cases/leaving.ts`, `docs/campaign-recordings.md`): what they said goes from the
  chat and from Antiphony, and no later chapter uses it or their voice. Anything new that keeps or plays what players say has to
  honour that. Have Antiphony delete many recordings with `forgetRecordings`, never in a loop: it takes about twenty a minute.
- **A reply isn't an answer.** A campaign is a group chat, shown as one stream (`docs/table-talk.md`): what's said under a post is people
  talking (`use-cases/chat.ts`), answers the campaign's standing "At the table" prompt and never the question, and must
  teach nothing and reach no chapter. Nothing can be replied to that the whole party can't see. **The path is the
  exception** (`docs/play.md`, `use-cases/path.ts`): whenever no place is open the characters talk, replies too, and it counts,
  but only once the stretch ends (`settlePath`), so "That was me" can take it back to the table until then.
- **A chat is the people; a campaign is what they play** (`use-cases/chats.ts`, `docs/chats.md`). On screen it's "the group". Every campaign is in one, and whoever joins a
  campaign goes through `joinChatOf`; leaving one doesn't leave its chat (`use-cases/people.ts` does that). Being in a chat, or its admin, lets nobody into a campaign: only `campaignRole` says who may.
  **A group's road is where it talks while no campaign runs** (`use-cases/road.ts`, `docs/play.md`): kept as a campaign marked `road`, with Bardcast as its `dm`. Count or list campaigns with `campaignsIn` and `runningIn`, tell people with `everyoneIn`, and let a route change one only with `onRoad`.
  What an invite shows somebody who hasn't signed in is only what `use-cases/fire.ts` answers: a character's there only if its player said yes.
  Change a campaign with `changeCampaign`, never by saving an old copy. One that's ended takes nothing new: `requireCampaignMember` refuses unless a route says `evenIfEnded`.
- **Space URIs are spelled in one file.** Build, parse and validate record URIs only through
  `packages/domain/src/space-uri.ts` (and the `AtUri` schema, which uses it): no
  `startsWith("at://")`, no hand-split paths. Bardcast uses the Spaces beta `at:space/…` format
  (see `docs/spaces-beta-readiness.md`).
- **Members own what they write; the table owns what Bardcast generates.** Decided 2026-11-01
  (`docs/integration-with-core.md`). A standalone campaign has a space in its DM's account, and one under
  `BARDCAST_DID` (`did:web:bardcast.app`) at Antiphony. When a table wants to share identity and membership across multiple
  campaigns (or carry the group across apps), it can optionally link an **Atmosphere Group**
  (`org.atgrp.*`, `https://tangled.org/atmospheregroups.org/spec`) via `campaign.groupDid`. A player's
  replies and creation recordings are authored under the player's DID; chapters, seats and the action
  log belong to the table. Every Antiphony post names its author with `spaceAuthor` (`actor` for a
  member's own record, `authority` for Bardcast's). The authority there is still Bardcast's DID until
  group-account OAuth is wired (`docs/build-log.md`, M3b).
- **Fantasy time vs. real time.** In-world dates (fantasy calendars) are a plain **string** field. Each
  record's `createdAt` carries a real ISO timestamp for ordering, so a timeline can be scrubbed. Never
  put a 5-digit fantasy year in `createdAt`.
- **NSID namespace.** Root `app.bardcast.*` lives in one constant (`packages/domain/src/nsid.ts`).

## Architecture: ports & adapters

The orchestrator's `src/use-cases/*` express the loop in terms of **ports** (interfaces in
`src/ports/`). Every external capability is a port with a swappable adapter in `src/adapters/`. To add a
real capability, write an adapter — do not reach into a use-case and call a vendor SDK directly.

Ports: `AntiphonyGateway`, `PlayerRepo` (writes to a player's own account), `PlayerSpace` and `SpaceRecordings`
(the recordings there, and Antiphony's copies), `CampaignSpaces` (a campaign's spaces in its DM's account), `SpacePolicies` (who may use those, at Bouncer), `GroupHostGateway` (Atmosphere Groups `org.atgrp.*`), `NarrativeWriter`,
`VoiceCloner`, `AudioRenderer`, `IdentityProvider`, `EngagementChannel`, `DecisionModel`, `Store`,
`AntiphonyEvents` (Antiphony's signed webhooks), `Live` (one at a time, and telling whoever's watching; `docs/hosting.md`),
`ServiceAuthVerifier` (atproto service auth a space host sends Bardcast as managing app). Unimplemented
adapters are stubs marked `TODO(bardcast)`.

`DecisionModel` is a "System One" classifier (Cloudflare's Clef, or TypeSafe's Jev, both via the
Workers AI REST API): it picks among options we list and returns calibrated probabilities. It never
writes text. Trait inference uses it against the closed vocabulary in `packages/domain/src/traits.ts`;
ability-score traits are reserved and never set without the player: reply inference never
writes them, and during character creation Clef may only *suggest* a placement the player confirms
(`docs/character-creation.md`).

HTTP routes live in `src/routes/*`, one file per area, each a function `createApp` (`src/app.ts`)
calls; what several share is in `routes/shared.ts`.

When something a person would notice fails, call `reportFailure` (`use-cases/failures.ts`) instead of
only logging: whoever runs Bardcast sees it and can be alerted. Never put a player's words in it. See
"When something breaks" in `docs/hosting.md`.

## The engagement seam (why it's a port)

The player surface is decided as **PWA-first** with a **Bluesky-communities** option held open
(unreleased at time of writing). Both are adapters behind `EngagementChannel` so the choice isn't baked
into the loop. `apps/web` is the live PWA; `packages/engagement/src/adapters/bluesky.ts` is a stub.

## Stack

- npm workspaces, Node ≥ 26 (`.nvmrc`), TypeScript strict.
- `services/orchestrator`: **Hono** (matches Antiphony — lean JSON service, no framework magic).
- Styling: **Tailwind 4**, with only our own tokens (`packages/brand/theme.css`). `style` only holds what's worked out as it runs; the linter rejects a fixed value there.
- `apps/web`: **Vite + React**, the only app: players and DMs both use it, and it installs as a PWA. The DM
  console is its `/dm` page (`src/dm`), loaded only when opened. Decided 2026-12-22: no second app.
- Rules data: `@bardcast/srd`, a generated, typed subset of the D&D SRD 5.2.
- Validation: **Zod** (matches Antiphony).
- Identity: **@phonicfactory/atproto-cf-auth** (AT-Proto OAuth on Workers: players sign in with their own PDS; Bardcast never handles passwords). See `docs/hosting.md`.

## Conventions

- Shared types live in `@bardcast/domain` and are imported everywhere. Don't redefine them per app.
- Content that comes in variations is data in `@bardcast/domain`, not code: places (`PLACE_TEMPLATES`),
  ready-written moments (`MOMENT_LIBRARY`), lands (`LANDS`), readiness levels (`READINESS_PRESETS`), what the chat explains once (`LESSONS`), alert kinds
  (`ALERT_KINDS`). Add an entry; the typecheck and tests say if anything else is needed. Make a new
  template only when a second example is really coming.
- What a new page is built from (`Page`, `Section`, `Sheet`, `Button`, `Field`, `Notice`, `Dialog`, the
  type scale, the seal, `QuestionSheet`) lives in `@bardcast/app-kit`; `docs/ui.md` says which
  to use when. The linter rejects a raw `<button>` or `<dialog>` in an app.
- What the server answers the app with has one schema, in `packages/domain/src/api.ts`. A route answers
  with `respond(c, Schema, body)`; the app asks with `request`, `find` (403/404 is null) or `send` from
  `apps/web/src/request.ts`, never `fetch` (the linter rejects it). Never strict: an installed app can be
  days older than the server, so it ignores a field it doesn't know. An odd stored record is reported
  to whoever runs Bardcast and shown anyway; only an answer with a part missing is refused.
- Addresses are spelled in one file, `apps/web/src/routes.ts`. Going somewhere is an `href`, not a callback.
- A screen that asks a player something takes an `Asked` (`packages/domain/src/questions.ts`) and shows it
  with `QuestionSheet` or `AnswerRecorder`. Don't write a question or a recorder into a screen.
- Game-rules data (classes, species, equipment, …) comes from `@bardcast/srd`, the SRD 5.2. Its
  `src/generated` is produced by its importer from a pinned commit: never hand-edit it, and fix
  source errors in the importer's `CORRECTIONS`. Anything that shows SRD material to people also
  shows `SRD_ATTRIBUTION` (CC-BY-4.0); see `NOTICE`.
- Each lexicon JSON has a matching Zod schema in `@bardcast/domain`. Keep them in sync; the Zod schema
  is what runtime code validates against.
- Mark every unimplemented seam with `TODO(bardcast): ...` so they're greppable.
- The visual identity is "Felt & Vellum", `docs/brand.md` (it replaced the placeholder "Tavern
  Table" in September 2026). Colors, fonts, and voice lines come from `@bardcast/brand` (`theme.css`
  says what each is, `src/index.ts` points code at them), and are named for what they're for (`ground`, `sheet`, `next`), because
  a campaign will look like where its party is (`docs/lands.md`): ask `useLook` for a drawing, never which land it is; never write a raw colour, or a size like `p-[13px]`, in an app
  (the linter rejects them; add a named one to the brand package). The candle accent marks the single next action on a
  screen — one per screen, always.
- This is a sibling of `../antiphony` (the engine) and `../universe-starter-kit` (the
  canonical home of the canon/records conventions this repo follows — extracted from
  `../supper_club_secrets`, the original design precedent and an example world). Read those,
  don't fork them.

## Verify

```bash
npm install && npm run typecheck && npm run lint && npm run knip && npm test
```

To try it in a browser, `npm run dev:test-users` runs the whole app with people to sign in as (`docs/test-users.md`).

`knip` fails on files, exports and dependencies nothing uses, in the shared packages too: delete them, or say in `knip.json` why they stay.
