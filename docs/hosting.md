# Bardcast hosting

Where Bardcast runs. Updated 2026-10-07.

## Rule: Cloudflare only

Everything Bardcast hosts runs on Cloudflare. Nothing should be deployed to GCP, AWS, Vercel,
Fly or any other compute or database host, and new deploy config should target
Cloudflare (Workers, Workers Assets, R2, Hyperdrive, D1, Queues).

Third-party *APIs* we call are not hosting and are allowed: ElevenLabs (voice cloning
and TTS) and the AT-Proto network (users' PDSes, `bsky.social`).

## What is deployed today

Audited against the repo and the Cloudflare account on 2026-10-03.

| Piece | Where it runs | Source of truth |
|---|---|---|
| `apps/web`, the whole app (the DM console is its `/dm` page) | **Cloudflare Worker `bardcast`** (static assets, SPA fallback) | `wrangler.jsonc` |
| Orchestrator API (`services/orchestrator`) | **The same Worker**, for `/api/*`, `/atproto/*`, `/xrpc/*`, `/.well-known/did.json` and `/healthz` (`run_worker_first`) | `services/orchestrator/src/worker.ts` |
| Engine (Antiphony) | **Cloudflare Worker `antiphony-core-api`**, R2 `antiphony-r2-bucket` | Antiphony's own repo |
| Database | **D1 `bardcast`**, binding `DB`. Tables are created on the first API request, including `sheet_versions`, `campaign_seats` and `campaign_actions` (the old `character_sheets` table stays in existing databases, unread) | `services/orchestrator/src/adapters/d1/d1.ts` |
| Chapter audio | **R2 `bardcast-audio`**, binding `AUDIO_BUCKET` (create once with `npx wrangler r2 bucket create bardcast-audio`). Streamed via `GET /api/campaigns/:campaignId/chapters/:chapterId/audio` | `wrangler.jsonc`, `services/orchestrator/src/adapters/r2-audio-storage.ts` |

**The test copy (2026-12-23).** A second Worker, `bardcast-test`, runs the app with made-up people in it,
behind a password, sharing nothing with this one. It's deployed by hand. See `docs/test-users.md`.

**CI and deploy (2026-10-11).** `.github/workflows/ci.yml` runs typecheck, tests and the build on
every PR and every push to `main`. `.github/workflows/deploy.yml` deploys the Worker with
`wrangler deploy` only after CI is green on `main`, then checks that the new version is up at
`https://bardcast.app`. If it isn't, the version that was live before goes back and the run fails.
Only the Worker goes back, not D1 or R2, so a change to the tables has to keep working with the
version before it. A setting added to the Worker in Cloudflare's dashboard as plain text is lost at
the next deploy: put it in `wrangler.jsonc` under `vars`, or add it as a secret. Dependabot
(`.github/dependabot.yml`) opens weekly pull requests for npm packages and GitHub Actions. There is
no Dockerfile and no non-Cloudflare deploy config.
`npm run dev:orchestrator` still runs the orchestrator under Node for local development,
with its in-memory store (or Postgres when `DATABASE_URL` is set).

## Sign-in (AT-Proto OAuth) on Workers

Sign-in uses [`@phonicfactory/atproto-cf-auth`](https://github.com/phonicfactory/atproto-cf-auth),
the package Brad's Bluesky apps share. Its README covers how it works. In Bardcast:

- **Server.** `AtprotoIdentityProvider` creates the package's auth with `basePath: "/atproto"`
  and a `d1Store` on the `DB` binding (one `bsky_auth` table, created on first use).
  Everything stored is sealed under the `SESSION_SECRET` Worker secret. Without that
  secret, the API answers `503 server_not_configured`. Changing it signs everyone out.
- **What it asks for** (`services/orchestrator/src/adapters/atproto/scopes.ts`):
  - **At every sign-in:** `atproto`, plus `repo:` scopes for the character's profile and sheet versions,
    which are written to the player's own repo once they agree, and `actor.rpg.stats`, written only when
    they press Sync to rpg.actor.
  - **Declared, never asked at an ordinary sign-in:** the Atmosphere Groups (`org.atgrp.*`) scopes
    (`BARDCAST_GROUP_SCOPE`), i.e. personal member calls to a group host
    (`rpc:org.atgrp.{requestJoin,cancelJoinRequest,leaveGroup}?aud=*`), reading `org.atgrp.meta/self`, and
    the player's `org.atgrp.confirmation` in `org.atgrp.members/self`. No screen uses groups yet. The client
    metadata publishes them, so one can ask for them later.
  - **At every sign-in, where the provider knows it** (`PLAYER_SPACE_SCOPE`): the player's own private space,
    for their character-creation recordings, and uploading audio. A provider without spaces refuses, and the
    sign-in is asked again without; those players' recordings stay with Antiphony. Someone already signed in
    is asked the next time they sign in.
  - **The same way, for campaigns:** saving and deleting answers in a campaign's spaces, whoever's account they're in
    (`CAMPAIGN_PLAYER_SCOPE` for the table's, `PRIVATE_PLAYER_SCOPE` for one player and the DM), and for whoever may
    host, making those spaces in their own account (`CAMPAIGN_HOST_SCOPE`, `PRIVATE_HOST_SCOPE`). Bardcast reads them as itself, with `ANTIPHONY_SERVICE_AUTH_KEY`; without that key or
    `BARDCAST_DID`, answers stay with Antiphony ([`campaign-recordings.md`](campaign-recordings.md)).
  - Every scope is built by `@atproto/oauth-scopes` and checked in `scopes.test.ts`.
- **Managing app (`checkAccess`) and DID document (`/.well-known/did.json`).** `BARDCAST_DID` is set
  to `did:web:bardcast.app` in `wrangler.jsonc` `vars`. When configured, the Worker automatically
  serves `GET /.well-known/did.json` (deriving `#atproto` from `ANTIPHONY_SERVICE_AUTH_KEY` and
  publishing `#atproto_space_host` and `#bardcast_spaces`) and answers
  `GET /xrpc/com.atproto.managedspace.checkAccess` (both routed to the Worker by
  `run_worker_first`). Without `BARDCAST_DID`, `did.json` answers 404 and `checkAccess` answers 501.
- **Bouncer.** `BOUNCER_DID` in `wrangler.jsonc` `vars` names the shared [Bouncer](https://github.com/phonicfactory/bouncer) as the
  managing app of campaign spaces made from now on, and Bardcast tells it who's in each, signed with `ANTIPHONY_SERVICE_AUTH_KEY`.
  Bouncer has to allow it: `did:web:bardcast.app` needs `app.bardcast.space` in Bouncer's `SPACE_POLICY_WRITERS`. The DID is written into
  each space, so changing it leaves the spaces already made asking the old one. Without it, new spaces ask Bardcast's own `checkAccess`.
- **Confidential client (optional).** With the `OAUTH_PRIVATE_KEY` secret (an ES256 private JWK,
  as JSON, with a `kid`), token requests are signed (`private_key_jwt`) and the public half is
  served at `/atproto/jwks.json`. Authorization servers give confidential clients much longer
  sessions, which Bardcast needs to act for a table between visits. Generate one with
  `node -e "import('@atproto/jwk-jose').then(async ({JoseKey}) => console.log(JSON.stringify((await JoseKey.generate(['ES256'], 'k1')).privateJwk)))"`
  and set it with `npx wrangler secret put OAUTH_PRIVATE_KEY`. Without it Bardcast stays a public
  client. Local development on `127.0.0.1` is always public.
- **Alerts (optional).** With the `VAPID_PRIVATE_KEY` secret (an ES256 private JWK, as
  JSON), players can turn on alerts for a quiet campaign getting talking, new episodes and
  questions, and DMs for secrets and for when all their answers are in. Without it nobody is
  offered them; the "new episode" card at home works either way. Generate and set it in one step, so
  the key is never printed:
  `node -e "crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']).then(k=>crypto.subtle.exportKey('jwk',k.privateKey)).then(k=>console.log(JSON.stringify(k)))" | npx wrangler secret put VAPID_PRIVATE_KEY`.
  Set it once: browsers subscribe to that key, so changing it silences every alert until each player
  turns them on again. iPhones and iPads only allow alerts once Bardcast is on the Home Screen
  (`apps/web/public/manifest.webmanifest`).
- **Outside a request.** `auth.restore(did)` returns a stored session for background work; the
  Worker sets the package's `origin` to the request's origin.
- **Workers.** Workers refuse `redirect: "error"`, which AT-Proto's identity lookups ask for.
  The package (0.2.1 and later; Bardcast is on 0.7.1) resolves handles and DIDs without it; before that every sign-in
  failed with "We couldn't find that handle".
- **Browser.** `apps/web/src/session.ts` uses the package's headless client, and reads a
  failed sign-in back from `?auth_error=` (the sign-in dialog then opens by itself to show it).
  `LoginDialog` runs on the package's sign-in controller with Bardcast's own markup:
  - **Remembered accounts.** After a real sign-in the account is remembered on the device
    (`createRecentAccounts`, localStorage, no tokens), and the dialog offers "Continue as" cards
    with a ✕ to forget one. Remembering looks the profile up on Bluesky's public API (the DID only).
    The newest card is the dialog's candle; without one, the submit is.
  - **Sign-up.** "Create one on Bluesky" calls `signUp()`: the host's sign-up page opens (the
    server's default `signUpServers`, `https://bsky.social`), and the new account comes back
    signed in through the same callback. A sign-up asks for the base scopes only; the space
    scopes need an existing PDS to check, so they come at a later sign-in.
  - **Typeahead.** Handles are suggested as you type (on since 2026-12-23: remembering your exact handle
    is a real hurdle). Your browser sends what you've typed to Bluesky's public search. The dialog and
    Your data both say so.
- **One origin.** The web app and the orchestrator share an origin, so the `bsky_sid`
  session cookie is first-party (`SameSite=Lax`), and the web build calls the API with
  relative URLs. `VITE_ORCHESTRATOR_URL` overrides that.
- **Local dev.** Sign in through `npx wrangler dev` and open the app at `http://127.0.0.1:8787`,
  not `localhost`: Bluesky's development client redirects to the loopback IP. `vite dev`
  points at `http://127.0.0.1:8787`.
- **`X-Acting-Did`** is honoured only with the stub identity provider (local dev and
  tests). With real sign-in on, only the session cookie names the caller.
- **Lock.** A refresh token can be used once, so two isolates refreshing one player's session at
  the same moment would leave one holding a spent token and sign the player out. The Worker
  binds the `AuthLock` Durable Object as `AUTH_LOCK` (root `wrangler.jsonc`, exported from
  `worker.ts`) and passes `durableObjectLock(env.AUTH_LOCK)` as the package's `requestLock`, so
  every restore of a DID's session queues at one place. It costs two Durable Object requests per
  restore. If the Durable Object can't be reached, the restore goes ahead without it (logged),
  rather than signing anyone out. Local Node dev has no binding and uses the per-process lock.

## Antiphony's news, and screens that update by themselves

Antiphony signs and sends a webhook when it has finished with a recording's words. The Worker asks for
them at `/api/antiphony/events` on every scheduled run (every 15 minutes), so there's nothing to set up, and a
first deploy or a new address takes up to 15 minutes to start hearing. It checks each one against the key in
Antiphony's DID document, and ignores any over five minutes old (`adapters/antiphony-events.ts`).

Every campaign, and every character being made, has a `LiveRoom` Durable Object (`LIVE`, `adapters/live-room.ts`)
holding the sockets of whoever's watching. It only says that something changed; the app then asks for it, signed in as
itself. In a campaign that's after any change anyone makes, and when an answer has been read (`use-cases/turns.ts`).
Work on one creation, or on what a character's answers teach, is done one at a time with the `AUTH_LOCK` lock, under
`live:` names, so Antiphony's news and the app checking back never ask the same question or clone the same voice twice.

If any of it is down, the app still checks back: every few seconds in a creation, every 30 in a campaign (every two minutes over a line that looks fine), and whenever
someone comes back to it. The DM's "Check for answers" reads every answer again. Local Node dev has only that.

## Target for the pieces not yet deployed

| Piece | Cloudflare target |
|---|---|
| Chapter / voice audio | R2 (zero egress, which matters for an audio product) |
| Generation pipeline (write → render) | Queues + a consumer Worker writing to R2; long renders stay async |

## Audio provider: ElevenLabs

Both audio ports target **ElevenLabs**, one provider covering two roles:
- `VoiceCloner` → voice cloning: player samples → a `voice_id` stored as
  `VoiceProfile.modelRef`.
- `AudioRenderer` → TTS with those `voice_id`s; multi-character chapters render
  per-speaker and stitch (or via the dialogue API).

ElevenLabs requires consent/verification for voice clones, which makes the existing
`VoiceProfile.consent` field a real gate.

**Through Cloudflare AI Gateway** (decided 2026-10-28). Set `AI_GATEWAY_ID` (with
`CLOUDFLARE_ACCOUNT_ID`) and two kinds of call go through the gateway:

- **Text-to-speech** goes to `gateway.ai.cloudflare.com/v1/{account}/{gateway}/elevenlabs/...`
  instead of `api.elevenlabs.io`.
- **Clef (the `DecisionModel`)** goes to the gateway's `workers-ai/{model}` route instead of the
  Workers AI REST API. It uses the same `CLOUDFLARE_AI_TOKEN`.
- **Claude (the `NarrativeWriter`)** goes to the gateway's `anthropic` route, with our own
  `ANTHROPIC_API_KEY`.

That puts all AI spend in one place, with logs, rate limits, retries and caching. Caching suits the narrator's fixed lines: the session-zero opener and name question
are the same text every time. `AI_GATEWAY_TOKEN` is only for an authenticated gateway.

- **We still use our own ElevenLabs key and account.** The gateway passes the call through, so
  the players' cloned voices work. We don't use the ElevenLabs models in the Workers AI catalog.
  When Cloudflare bills for one of those, it runs on Cloudflare's ElevenLabs account, where our
  clones don't exist. It isn't confirmed whether the catalog models take a custom voice ID with
  our own key.
- **Voice cloning goes straight to ElevenLabs.** It uploads the players' raw recordings, which
  shouldn't sit in gateway logs.
- **The gateway logs requests by default.** For text-to-speech that's chapter and narrator text.
  For Clef and Claude it's the players' own words: the transcripts of their replies, including session zero,
  whose recordings are otherwise kept private in their space. Turn logging off on the gateway, or
  set a short retention, before real players use it.

## The support address

"Your data" tells people to write to `support@bardcast.app` to ask about their data or have it
deleted (`apps/web/src/operator.ts`), so it has to reach someone. In Cloudflare, open the
`bardcast.app` zone's Email Routing, turn it on, verify the inbox it should forward to, and add a
rule for `support` (done for bardcast.app, December 2026). Send it a message from another account to check.

## Who can host

Bardcast pays for every chapter's writing and voices, so hosting is by invitation. Whoever is in
`BARDCAST_OPERATORS` can always host, and sees "Who can host" on their You page, where they add
people by handle and take them off. Nobody else can see the list or change it. Anyone can play in a
campaign they're invited to. Anyone in a chat that a host started can start a campaign in it too, with up to
three running at once ([`chats.md`](chats.md), "Who pays").

- **Taking someone off** leaves their campaigns as they are, but they can't make new ones, or write
  or voice new chapters, and nor can anyone else in the chats they started.
- **Set `BARDCAST_OPERATORS` first** (below). Without it, nobody can host or say who can.
- Local development with the stub sign-in lets everyone host. The rules are in
  `services/orchestrator/src/use-cases/hosts.ts`.

## When something breaks

Failures a person would notice go through `reportFailure` (`use-cases/failures.ts`): logged, kept
in the `failures` table (one row per kind, `FAILURE_KINDS` in `@bardcast/domain`), and sent as an
alert to whoever runs Bardcast, at most once an hour per kind. The app reports crashes,
microphones that don't work, and answers from the server that don't match their schema (which
field and what's wrong with it, never the value), for people who are signed in.

- **Set it up.** `npx wrangler secret put BARDCAST_OPERATORS` with your DID (commas between
  several). Then "What went wrong" appears on your You page, and "When something breaks in
  Bardcast" among your alerts. Alerts need `VAPID_PRIVATE_KEY`; the list doesn't.
- **Stuck chapters.** Every 15 minutes the Worker puts back chapters that have been written or
  voiced for over half an hour (`freeStuckChapters`): the server stopped partway, and the DM can
  try again.
- **Never a player's words.** Whoever runs Bardcast may be playing too, so an error's text must
  not quote a transcript or a secret.
- **Not covered.** The Worker being down altogether, a database it can't reach, and crashes
  before sign-in. For the first two, look at the Worker's logs in Cloudflare.

## What deploy setup is automatable

Can be authored in-repo: `wrangler` configs for each Worker, R2 buckets, Queues,
secrets slots (`wrangler secret put` for the ElevenLabs key and the Antiphony service
token), and Workers Builds settings. Account-level steps stay manual: billing,
DNS/domain setup, and supplying secret *values*.

One requirement lives on Antiphony's side, not ours: its deployment needs its service identity
key configured (`ANTIPHONY_SERVICE_SIGNING_KEY`, published on `did:web:api.antiphony.dev`; this
replaced `ANTIPHONY_PLAYBACK_SECRET` in Antiphony 0.12.2/0.12.3). Every Bardcast recording goes
into an atproto space (the campaign's, or the player's own), and Antiphony refuses to create a
space when it couldn't sign the playback links that keep that audio private. So without the
service identity key, publishing a prompt fails rather than storing audio in the open. Those links
expire within the hour: Bardcast reads one when it needs the audio and never stores it.
