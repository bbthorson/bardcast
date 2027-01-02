# Build log

What was built on the way to a first real episode, milestone by milestone, up to 2026-12-23. What's left to do
before going live is in [`ROADMAP.md`](../ROADMAP.md).

## MVP definition (exit criteria)

One full loop on real infrastructure: a DM publishes a prompt → players reply in recorded audio →
trait/voice signal accumulates → the readiness gate passes → Bardcast writes a chapter, renders it
in the players' cloned voices, and suggests the DM new prompts — with all state persisted (survives
a restart) and the loop deployed per [`docs/hosting.md`](./hosting.md).

## M0 — Baseline (done)

What's real and verified today, so the checkboxes below start from an honest floor:

- Domain model + Zod schemas mirroring the lexicons; the **readiness gate**; the seeded SRD
  **dice/resolution engine** (tested).
- **AT-Proto identity**: real OAuth provider mounted at `/atproto`, consumed by `apps/web` sign-in.
- **Antiphony client** (`packages/antiphony-client`) wired behind the gateway port, fetch-mock tested.
- Orchestrator loop skeleton: five use-cases with API routes, loop test runs end-to-end on stubs.
- `apps/web` front door: six screens, branded, deployed to Cloudflare (Worker `bardcast`, static assets).
- Campaign canon seed: *Sir Gawain and the Green Knight* (OKF, Pinakes 1.0.2, linted in CI).

## M1 — Rename + hardening

No external dependencies; can start immediately.

- [x] **Antiphony rename**: the engine was separated from VoxPop, so retired the old name —
      `VoxPopGateway` port → `AntiphonyGateway`, `@bardcast/voxpop-client` → `@bardcast/antiphony-client`,
      the `VoxPopPrompt`/`VoxPopReply` types → `AntiphonyPrompt`/`AntiphonyReply`, the `voxpop`
      service field → `antiphony`, gateway file names, and a doc sweep. Also bumped `@phonicfactory/antiphony-shared`
      to `^0.7.0` and dropped the local `BlobRef` mirror in favour of its `BlobRefSchema`.
- [x] **Finish the voxpop→antiphony purge**: purged `voxPopPromptUri`/
      `voxPopReplyUri` domain + engagement-port field names to `antiphonyPromptUri`/
      `antiphonyReplyUri`, the `VOXPOP_BASE_URL`/`VOXPOP_SERVICE_TOKEN` env vars to
      `ANTIPHONY_BASE_URL`/`ANTIPHONY_SERVICE_TOKEN`, updated config fields, and
      bumped `@phonicfactory/antiphony-shared` to `^0.7.0`.
- [x] Zod-validate orchestrator request bodies and gate writes behind an authenticated DID session
      (`services/orchestrator/src/app.ts`).
- [x] Handle cross-origin cookie posture (`SameSite=None; Secure` in prod, `Lax` in dev) with CORS credentials
      support for the web app talking to the orchestrator on a separate origin.
- [x] Identity prod-hardening: replace the single-instance OAuth refresh lock with a cross-instance
      Durable Object lock (`AuthLock`, `docs/hosting.md`). (ES256 signed service-auth
      JWTs to Antiphony shipped in PR #42.)

## M2 — Persistence

Everything downstream is fake until state survives a restart.

- [x] Decide the `Store` backing: **PostgreSQL** matching Antiphony's narrow `SqlClient` port design
      (drivers for Neon HTTP, `pg`, and in-process PGlite for tests).
- [x] Production backing under the Cloudflare-only rule: **D1** (`D1Store`, binding `DB`), deployed;
      see `docs/hosting.md`.
- [x] Real `Store` adapter (`PostgresStore`) replacing `in-memory-store.ts`, with auto-migration (`migrate.ts`)
      and bootstrap for the *Sir Gawain and the Green Knight* seed.
- [x] Persistent AT-Proto sessions: now the shared `@phonicfactory/atproto-cf-auth` package with a D1
      store (see `docs/hosting.md`).

## M3 — Campaign lifecycle API + wiring the front door

The `apps/web` screens exist but manage state client-side; give them real endpoints.

- [x] `POST /api/campaigns` — create a campaign, persist via `Store`, creator DID as DM.
- [x] `GET /api/campaigns` — list campaigns for authenticated DID.
- [x] Invite codes: `POST /api/campaigns/:campaignId/invites` mints code; `POST /api/campaigns/join`
      validates code and adds the player's DID to the roster.
- [x] Wire `CreateCampaign`, `JoinInvite`, and `Dashboard` to those endpoints; support dynamic campaign
      and character URLs with live orchestrator state.

## M3b — Characters

The player makes and owns their characters; a campaign seats them. Design and decisions:
[`docs/character-creation.md`](./character-creation.md).

- [x] Player-owned **character sheet** as immutable versions (`prev` chain, real TID + CID refs,
      stale writes refused), written only through `use-cases/sheets.ts`.
- [x] **Campaign seat** branched from a sheet: reset to the table's starting level, starting items per
      the campaign's gear policy, levels earned at the table, reply-inferred traits.
- [x] Append-only **action log** (`campaign.action`) committed per finished chapter; seat hit points,
      conditions and items derived by replaying it.
- [x] Seats close; **bringing progress home** carries levels and gear (never hit points) back as a new
      sheet version, or asks the player when histories diverged.
- [x] **SRD 5.2 data** (`packages/srd`): generated from a pinned 5e-bits commit, validated,
      spot-checked, attributed (CC-BY-4.0).
- [x] AC and attack math from equipped gear (SRD armor and weapons): `armorClassOf` and
      `attacksOf` in `packages/domain/src/combat.ts`, surfaced on `PlayedSeat` via `playSeat`.
- [x] Character creation, session-zero use-cases: the Bardcast narrator talks with the player one
      attribute at a time until Clef reads it as settled or the player picks; each follow-up is
      written and voiced for that player (`use-cases/creation.ts`, `/api/creations`).
- [x] A real `NarrativeWriter` for session zero: Claude writes the narrator's follow-up questions
      and the reveal card (`adapters/anthropic/narrative-writer.ts`, with `ANTHROPIC_API_KEY`).
      Chapters came with M5.
- [x] Starting kits and the origin feat on the first sheet (`startingKitFor`, `originFeatOf` in
      `packages/domain/src/starting-kit.ts`, wired in `confirmCharacter`).
- [x] Character creation screens: session zero (record or type, hear the narrator, tap to pick,
      confirm the name) and the reveal card (front with "not quite", back with score placement and
      background increases), from the You tab.
- [x] The invite flow's character picker: joining with a character branches a seat from its sheet
      (`use-cases/seats.ts`); make someone new for a table and take the seat when saved.
- [x] The seal press from the player's voice (`packages/domain/src/seal-imprint.ts`). (The table's starting kit on a new seat is now wired
      via `startingKitFor` in `use-cases/seats.ts`.)
- [x] The web app stops keying a joined character by the player's DID: a table's party shows the
      character each player brought. (Players who joined before choosing are still keyed by DID.)
- [x] Update the authority table in Antiphony's `specs/atproto-authority-model.md`: D2 says sheets
      are the player's; D6 records the character model.
- [x] Decide where character-creation recordings live: a private space per player under Bardcast's
      DID, created when they start their first character (Antiphony D6).
- [x] **Antiphony playback signing configured:** `ANTIPHONY_SERVICE_SIGNING_KEY` (which superseded
      the retired `ANTIPHONY_PLAYBACK_SECRET`) and `ANTIPHONY_SERVICE_PUBLIC_KEY` are configured on
      `antiphony-core-api`. Antiphony's side shipped in its PR #190 (API contract 0.8.0): the spaces
      API, uploads and posts into a space, and signed playback links that expire within the hour.
      Campaign prompts and replies now go into the campaign's space (below), so the promise on
      `/your-data` that a table's answers stay with the party holds for them.
- [x] Bardcast's side of spaces, for the table: `AntiphonyGateway.ensureSpace` puts the space
      (`PUT /api/v1/spaces/{type}/{skey}`, Bardcast as managing app for both policies) before a
      prompt is published into `campaignSpace(campaignId)`; a reply's audio is uploaded into its
      prompt's space, read off the prompt's URI; an upload that lands anywhere else is refused
      before posting. Playback URLs are used at once and never stored (`AntiphonyPrompt.audioUrl`,
      `AntiphonyReply.audioUrl`).
- [x] Character-creation recordings into `playerSpace(did)` (`use-cases/creation.ts` ensures
      `playerSpace(did)` and posts narrator questions and player replies into it).
- [x] Episodes into the campaign's space: `generateChapter` publishes rendered episode audio into
      `campaignSpace(campaignId)` (`spaceAuthor: "authority"`) and stores `antiphonyPostUri` on
      `Chapter`, with DM/party-gated playback fallback in `/api/campaigns/:id/chapters/:id/audio`.
- [x] **Before the first kept recording:** pass the prompt's real CID on every reply, and confirm
      Antiphony has switched space records' author segment to Bardcast's DID (Antiphony D8, decided
      2026-10-11; `docs/integration-with-core.md`). A published Prompt now keeps
      `antiphonyPromptCid` with its URI, the reply route takes the CID from it (never from the
      client), and `createReply`'s `promptCid` is required: the `"bafyplaceholder"` fallback is gone.
      Antiphony 0.9.0 refuses a mismatched CID (`REPLY_CID_MISMATCH`) and mints space URIs with its
      app DID in the author segment; Bardcast reads only the space type/key and the rkey off a URI,
      and the player only from `authorDid`.
- [x] **Before the first kept recording: player authorship** (decided 2026-11-01,
      `docs/integration-with-core.md`; Antiphony's `specs/audio-service-and-groups.md` G5). A
      DM's prompts, a player's replies and a player's creation answers are authored under their
      own DID (`spaceAuthor: "actor"`, Antiphony 0.10.1); the narrator's questions under Bardcast's.
      The client refuses a member's post an older Antiphony sealed under Bardcast's DID.
- [x] **Creation recordings in a private space in the player's own account** (2026-12-24), or with
      Antiphony if it can't hold them (`docs/spaces-beta-readiness.md`, "The player's own space").
- [x] **What's said in a campaign in its speaker's own account** (2026-12-24, `docs/campaign-recordings.md`), and since
      2026-12-25 in a space for exactly who may hear it, the DM's questions included (`docs/play.md`, "Spaces").
- [ ] **Tables as Atmosphere Groups (`org.atgrp.*`, optional)** (G4): standalone campaigns run in a
      campaign space under `BARDCAST_DID` (`did:web:bardcast.app`); an Atmosphere Group DID
      (`campaign.groupDid`) is only needed when a table runs multiple campaigns sharing one identity
      and roster (or wants cross-app group portability). Foundation landed: `@bardcast/domain`
      `org.atgrp.*` schemas & `campaignGroupPolicy`, `scopes.ts` migrated from `fyi.opensocial.*` to
      `org.atgrp.*`, `GroupHostGateway` port + `AtprotoGroupHostGateway` adapter (`resolveGroup`,
      `requestJoin`, `cancelJoinRequest`, `leaveGroup`, `confirmMembership`, `removeConfirmation`),
      `/api/groups/:did` & `/api/campaigns/:id/group{,/join,/leave}` routes, and `groupDid` authority
      support in `checkSpaceAccess`. Remaining: group-account OAuth (`prompt=create` + shared app
      sessions) to create groups and provision campaign modality spaces directly on a group host.
- [x] **Spaces public beta readiness** (2026-12-01; `docs/spaces-beta-readiness.md`): audited
      2026-11-14, redone 2026-11-22. Bardcast serves `com.atproto.managedspace.checkAccess`, builds
      its scopes with `@atproto/oauth-scopes`, and parses record URIs with `@atproto/syntax`.
- [x] **Turn on `checkAccess`:** `BARDCAST_DID=did:web:bardcast.app` is set in `wrangler.jsonc`, and
      `/.well-known/did.json` publishes `#atproto`, `#atproto_space_host`, and `#bardcast_spaces`
      (`docs/spaces-beta-readiness.md`).
- [x] **Lint** (2026-11-14): ESLint across every workspace (`eslint.config.mjs`), in CI with zero
      warnings. Beyond the recommended sets it enforces two CLAUDE.md rules: record URIs only
      through `space-uri.ts`, and no vendor imports in use-cases.
- [x] Turn on the React Compiler rules of `eslint-plugin-react-hooks` (`set-state-in-effect`,
      `refs`): fixed all 14 findings across `apps/web` and `apps/dm` and enabled both rules in
      `eslint.config.mjs`.
- [x] **Before the first kept recording: the space URI format.** Switched to `at:space/{authority}/…`
      in `space-uri.ts` and test fixtures, and graduated the four Spaces packages off
      `0.0.0-spaces-alpha-*` onto their stable releases (`@atproto/syntax` 0.8.0,
      `@atproto/oauth-scopes` 0.6.0, `@atproto/crypto` 0.5.9, `@atproto-labs/did-resolver` 0.4.0).
- [x] **Join consent:** the join flow (`JoinInvite.tsx`) says chapters belong to the table and stay after a player
      leaves (G3).
- [x] **Pick the real NSID root**: swapped `game.bardcast` → `app.bardcast`
      (`packages/domain/src/nsid.ts`, `lexicons/app/bardcast/`). Space type lexicons still need to be
      published (with `_lexicon` DNS TXT records on `bardcast.app`) before adding space scopes.
- [x] At Antiphony 1.0, move from REST to XRPC through the generated client (Antiphony's
      `specs/xrpc-surface.md`, rollout phase C).
- [x] Move onto the shared `@phonicfactory/antiphony-client` when Antiphony publishes it, replacing
      `packages/antiphony-client` (Antiphony's `specs/cross-repo-design.md` §5).
- [x] Adopt `@phonicfactory/antiphony-shared` 0.9.0 (pinned exactly), and drop the local space shapes in
      `packages/antiphony-client/src/types.ts` for its `SpaceKeySchema`, `SpacePolicySchema` and
      `SpaceViewSchema`.
- [ ] Decide campaigns with fixed characters (the Green Knight casting Gawain): a `characterPolicy`.

## M4 — Voice pipeline (ElevenLabs)

- [x] `VoiceCloner` adapter (`ElevenLabsVoiceCloner`): IVC creation via POST /v1/voices/add using audio samples,
      shared PVC import from private link, and revocation via DELETE /v1/voices/{voice_id}.
- [x] `AudioRenderer` adapter (`ElevenLabsAudioRenderer`): speaker-tagged multi-voice TTS synthesis, binary
      audio frame concatenation, and R2 storage persistence (`AUDIO_BUCKET`, streamed via
      `GET /api/campaigns/:campaignId/chapters/:chapterId/audio`).
- [x] Orchestrator voice endpoints (`/api/voice`, `/consent`, `/ivc`, `/pvc`, `DELETE /api/voice`) keyed by
      player DID, with `apps/web` `VoiceClone` wired live and DID-keyed voice resolution across readiness,
      ingest, and chapter generation.

## M5 — Narrative engine

- [x] Real `NarrativeWriter` adapter (`ClaudeNarrativeWriter`, on Pinakes Scene Mode, 2026-12-22): plan, dice,
      then a script by speaker. Never yet run in production. It writes from the campaign's title and premise, not
      from the canon in `content/campaigns`.
- [x] Wire the Resolve stage: `generateChapter` runs proposed checks through `abilityCheck` with
      each character's played sheet modifier (`playSeat`, `modifierFor`), persists `rollLog` and
      `beats`, and commits actions with `commitChapterActions` once the chapter is `ready`.
- [x] Trait inference from reply transcripts in `ingest-replies`, through the `DecisionModel` port
      (Clef-flash on Workers AI) over a closed trait vocabulary. Independent of the `NarrativeWriter`.
- [ ] Drive inference from reply transcripts (onto the durable `CharacterProfile`).
- [x] `suggest-prompts` consults the `NarrativeWriter` for story-momentum prompts instead of the
      gap-fill heuristic alone.

## M6 — Player surface + delivery

- [x] `apps/player`: upload audio replies directly to the orchestrator BFF (`POST /api/campaigns/:id/characters/:charId/reply`)
      which proxies to Antiphony and triggers character signal ingestion. Inline prompt answering and chapter
      playback are also wired directly in `apps/web` (`components/campaign/`).
- [x] Web Push (VAPID) so players hear about new chapters (`adapters/web-push.ts`, `apps/web/public/sw.js`). Needs the
      `VAPID_PRIVATE_KEY` secret (`docs/hosting.md`).
- [x] Alerts for new questions to players, and new secrets to the DM, each its own choice per device.
- [x] "Share to your group" on questions and told chapters: a link for whatever chat the party already uses
      (`packages/domain/src/links.ts`), opening at that question or chapter. A Bardcast number that posts in a text
      thread itself waits on whether what players type there should count as story.
- [x] Share one recorder hook between `apps/web` and `apps/player`: both now use `useAudioRecorder`
      from `@phonicfactory/antiphony-capture-kit`.

## M7 — DM console + first episode

- [x] `apps/dm`: real campaign/roster selection, AT-Proto session check, invite code minting, reply sync,
      readiness dashboard (with optional playtest thresholds), suggested prompts, prompt composer
      and publishing, and trigger for chapter generation with audio playback.
- [x] Bundle `apps/dm` under `/dm/` on the single `bardcast` Cloudflare Worker (same-origin `bsky_sid` cookie)
      and bind R2 `AUDIO_BUCKET` (`bardcast-audio`) for rendered chapter MP3s; Queues for long async renders
      wait on M5.
- [x] Failures are kept, shown and sent to whoever runs Bardcast (docs/hosting.md, "When something breaks").
- [ ] **MVP exit**: run one full episode loop end-to-end on the deployed stack with real players.

## After MVP — Places: the tavern, the road and the camp

Play between chapters. Decisions, data and build order in [`docs/places.md`](places.md).

- [x] The tavern: every campaign starts in one, with things to do that Bardcast drafts and the DM approves. Places are drawn from templates.
- [ ] Setting out together: "I'm ready", the nudge, whole-party checks on the server.
- [x] Leaving a campaign, and the DM taking a player out ([`docs/campaign-recordings.md`](campaign-recordings.md)).
- [x] Deleting a campaign, bringing it back, and until it goes downloading its chapters and choosing what goes from your own account ([`docs/deleting-a-campaign.md`](deleting-a-campaign.md)).
- [x] Deleting one for good after seven days.
- [ ] "Bring it back", pressed after the seven days on a page left open, should say the campaign has been deleted for good.
- [ ] A player with a campaign open when its DM deletes it should be told, rather than see it until the page refreshes.
- [ ] Camp: between chapters the party stays where the last one ended.
- [ ] The map: stops and forks, from the DM's notes.
- [x] The path: between places the characters talk to each other, and it counts ([`docs/play.md`](play.md)).
- [ ] Playing it: rolling, talking alone with the DM, exploring and battle.
- [x] The road: a group's characters talking while no campaign is running, and starting a group without one ([`docs/play.md`](play.md)).
- [ ] More to do: creation as the path.

## Next — A group chat where you're your character

Agreed 2027-01-01. The whole idea is in [`docs/group-chat.md`](group-chat.md), and its first piece in [`docs/chats.md`](chats.md).

- [x] A chat's own record: every campaign has one. On screen it's "the group".
- [x] Invites are to the chat.
- [x] Up to three campaigns running in one, started by anyone in it. Ending one. Leaving the chat, and choosing its admins.
- [ ] A DM leaving a campaign, and handing it over.
- [ ] The Lantern as a tavern, with a board for your chats and your room for settings.
- [ ] The chat's own page, and the DM running a campaign from the chat. The console goes.
- [ ] Reactions and inspiration.
- [ ] The chat looks like where the party is: Forest, then Caves, with Seas later ([`docs/lands.md`](lands.md)). Step 1, naming colours by purpose and making today's look Forest, is built.
- [ ] Onboarding for a group chat ([`docs/onboarding.md`](onboarding.md)): friends at the fire, and a first line. Step 1, making a character in the chat with questions that teach it, step 2, an invite opening on your friends at the fire, step 3, the lines they leave there, and step 4, walking into the chat, are built.
- [ ] Try Bluesky's group host, so a chat can be a real atproto group.

## Explicitly out of MVP

- Bluesky-communities engagement adapter (held open behind the port; API unreleased).
- A first question that fits the campaign: someone making a character from an invite is asked the DM's
  own opener instead of the usual one. Likely one optional field on the campaign record, beside
  `characterGuidance`. First, a creation has to know which invite it came from.
- Publishing the campaign lexicons. The character ones are ready to publish; see
  `docs/spaces-beta-readiness.md`, "Publishing our lexicons".
- Writing campaign records (seats, actions, chapters) to the campaign's space
  (`docs/integration-with-core.md`, "Who should host what"). Characters already go to players' own
  accounts (`docs/character-creation.md`).
