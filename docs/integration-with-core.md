# Bardcast ↔ Antiphony: identity, ownership and visibility

How Bardcast relates to the call/response engine (**Antiphony**). Updated 2026-10-11, after a
design review across Antiphony, Vox Pop and Bardcast. The platform side is in Antiphony's
[`specs/atproto-authority-model.md`](https://github.com/phonicfactory/antiphony/blob/master/specs/atproto-authority-model.md)
(D1, D2, D6, D8, replaced in part by `audio-service-and-groups.md`) and
[`specs/cross-repo-design.md`](https://github.com/phonicfactory/antiphony/blob/master/specs/cross-repo-design.md).

## Calling Antiphony

Antiphony is a **headless** store for AT-Protocol-shaped audio posts. It holds no user data and
does no user sign-in: AT-Proto OAuth is Bardcast's job (`@phonicfactory/atproto-cf-auth`).

- **One credential: AT Protocol ES256 signed service-auth JWTs.** Bardcast authenticates every
  XRPC call with `Authorization: Bearer <jwt>`, signed per request with its P-256 key
  (`ANTIPHONY_SERVICE_AUTH_KEY`), `iss: BARDCAST_DID`, `aud: ANTIPHONY_SERVICE_DID`, and
  `lxm` bound to the called XRPC method (`@phonicfactory/antiphony-client` `0.5.0`). That also establishes its
  tenancy (`originAppId`). Static `ANTIPHONY_SERVICE_TOKEN` bearers are retired.
- **The acting player is asserted per request.** Writes carry `X-Antiphony-Acting-Actor` and
  `X-Antiphony-Acting-Actor-Did`, both the player's DID. Antiphony stamps it on the post as
  `authorId` / `authorDid`. This is how every post is tied to its player.
- **One post record.** `dev.antiphony.audio.post`: no `reply` makes it a prompt, a `reply`
  (root and parent StrongRefs) makes it a reply. Audio is uploaded first
  (`dev.antiphony.audio.uploadAudio`), then referenced as a `dev.antiphony.embed.audio`.
- **One way in.** Bardcast reaches Antiphony only through `@phonicfactory/antiphony-client` behind the
  `AntiphonyGateway` port (`services/orchestrator/src/adapters/antiphony-gateway.ts`). The client
  imports the canonical codecs and NSIDs from `@phonicfactory/antiphony-shared`.

## Who keeps what

**Decided 2026-11-01** (Antiphony's [`specs/audio-service-and-groups.md`](https://github.com/phonicfactory/antiphony/blob/master/specs/audio-service-and-groups.md)): **members own what they write, and work Bardcast
generates belongs to the table.** A standalone campaign runs directly in a campaign space under
`BARDCAST_DID` (`did:web:bardcast.app`). When a table wants to share identity and membership across
multiple campaigns (or carry the group across apps), it can optionally link an Atmosphere Group
(`org.atgrp.*`, `campaign.groupDid`) with its own DID, with each campaign as a space under that
table's DID.

| Records | `at://` authority | Author segment (in a space) | Kept by |
| :--- | :--- | :--- | :--- |
| A DM's campaign prompts | the DM's DID, in the campaign's space or a player's private one, in their account | the DM's DID | the DM |
| A player's campaign replies and secrets | the DM's DID, in the campaign's space, or the player's private one, in the DM's account | the player's DID | the player: if they delete one or leave, it goes |
| Chapters, seats, the action log, state events | the table's DID, in the campaign's space | the table's DID | the table, including after a player leaves |
| Character-creation recordings | the player's DID, in their personal space | the player's DID | the player |
| The character: profile, sheet versions | the player's own DID, in their own repo | — | the player |

- **Chapters belong to the table.** Bardcast writes and renders them in the players' cloned voices,
  and they stay when a player leaves. The join flow must say so before a player takes a seat.
- **Hosting has moved for what players record.** Spaces went live on most players' PDSes, Bluesky's included, on
  2026-12-01. Creation recordings are saved in the player's own (`docs/spaces-beta-readiness.md`, "The
  player's own space"). Since 2026-12-24 so are campaign replies and secrets, in a space the DM's account owns
  ([`campaign-recordings.md`](campaign-recordings.md)). Anyone whose account can't has theirs hosted by Antiphony, as before, and served only to Bardcast. A space's authority is sealed into its URIs, so recordings already under Bardcast's DID
  keep their URIs and don't move.
- **A deleted reply a chapter used** leaves a dangling reference in the action log; the chapter
  stays.

**What the code does today.** Player authorship is built (2026-11-01). Each Antiphony post names
its author segment with `spaceAuthor`, and the `AntiphonyGateway` port makes every call site
choose:

| Post | `spaceAuthor` | Author segment |
| :--- | :--- | :--- |
| A DM's campaign prompt (`use-cases/publish-prompt.ts`) | `actor` | the DM's DID |
| A player's campaign reply, if their account can't keep it (`use-cases/private-questions.ts`) | `actor` | the player's DID |
| A player's answer in character creation, if their account can't keep it (`use-cases/creation.ts`) | `actor` | the player's DID |
| The narrator's question in character creation | `authority` | Bardcast's DID |

This needs Antiphony 0.10.1. An older one ignores the field and would seal Bardcast's DID in the URI
instead, so the client reads every member's post back and refuses one without the member's DID
(`SPACE_AUTHOR_IGNORED`). Not built yet:

- **The authority is still Bardcast's DID** for every post Antiphony hosts. Standalone campaigns run
  directly under `BARDCAST_DID` (`did:web:bardcast.app`). Tables running multiple campaigns (or
  wanting portable cross-app identity) can optionally link an Atmosphere Group DID
  (`campaign.groupDid`, `org.atgrp.*`, `https://tangled.org/atmospheregroups.org/spec`) and
  resolve/join/leave/confirm membership through `GroupHostGateway`; creating groups (`prompt=create`)
  and provisioning campaign modality spaces under the group DID wait on group-account OAuth support.

## Visibility

Every recording goes into a space (`packages/domain/src/spaces.ts`): a campaign's prompts, and the answers everyone
hears, in the campaign's space in the DM's account, which only the DM and Bardcast may read; what's between one player and the DM
in that player's private space there; whatever couldn't go in either, in
`campaignSpace(campaignId)` or a whisper space at Antiphony; a player's creation recordings in a space in their own account, or
the player's own space there (`creationSpace`) if it can't hold them.
Bardcast creates each space with `managing-app` read and write policies: it is the managing app,
and decides who hears what. A space on a PDS or group host names it in
`com.atproto.managedspace.policy` (`managingApp: {BARDCAST_DID}#bardcast_spaces`), and its host
asks Bardcast's `com.atproto.managedspace.checkAccess` (`docs/spaces-beta-readiness.md`). Audio in a space plays only from signed links that expire within the
hour, so a playback URL is used at once and never stored.

Bardcast content never appears in another app's surfaces: posts are isolated by `originAppId`.

## Setup (one-time per deployment)

1. **Publish Bardcast's P-256 signing key and space services** in `BARDCAST_DID`'s DID document:
   `#atproto` (or `ANTIPHONY_SERVICE_AUTH_KID`) for verifying ES256 service-auth JWTs,
   `#atproto_space_host` pointing at Antiphony, and `#bardcast_spaces` pointing at Bardcast's origin.
   The Worker serves this automatically at `/.well-known/did.json` when `BARDCAST_DID` is set
   (configured as `did:web:bardcast.app` in `wrangler.jsonc`), deriving `#atproto` from
   `ANTIPHONY_SERVICE_AUTH_KEY` at runtime.
2. **Set `ANTIPHONY_SERVICE_AUTH_KEY`** on the Bardcast Worker (`BARDCAST_DID` is in `wrangler.jsonc`
   `vars`, plus optional `ANTIPHONY_SERVICE_DID` if targeting a non-default Antiphony DID), and
   allowlist Bardcast's DID in Antiphony's `ANTIPHONY_ALLOWED_APP_DIDS`. `ClientAntiphonyGateway`
   calls `dev.antiphony.tenant.register` automatically on the first request if the DID is
   allowlisted but not yet registered.
3. **The Antiphony deployment needs its service identity key configured** (used to sign space
   playback URLs since Antiphony 0.12.2; `ANTIPHONY_PLAYBACK_SECRET` was retired in 0.12.3), or
   creating a space fails and so does publishing a prompt (see `docs/hosting.md`).

## Who should host what

Decided 2026-12-24 ([`campaign-recordings.md`](campaign-recordings.md)): **the DM's account owns a campaign's space, and
their PDS hosts it.** Bardcast is its managing app, so it decides who gets in. Bardcast runs no space server of its own.
Antiphony still hosts a second space for each campaign, under Bardcast's DID, with the DM's questions, the episodes, and the answers of
anyone whose account can't keep them. Don't build anything new that depends on it.

| | Today | Where it's going |
| :--- | :--- | :--- |
| Owning the space | the DM; Bardcast for the one at Antiphony | the DM |
| Deciding who gets in | Bardcast | Bardcast |
| Hosting it | the DM's PDS; Antiphony | the DM's PDS |
| Recordings | the player's PDS, with a working copy at Antiphony | the same |
| Episode audio | Antiphony | Antiphony |
| Records Bardcast writes (seats, actions, chapters, episode posts) | Bardcast's database; episode posts at Antiphony | the same, until another app needs to read them |
| Records members write | the player's own PDS; the DM's questions hosted at Antiphony | the member's own PDS |

Nothing that a member may not hear is in a campaign's space at Antiphony
any more: since 2026-12-23, a question only the DM hears, and every answer to it, is kept in whisper
spaces (`use-cases/private-questions.ts`).

## Open

- **Hosting Bardcast's own campaign records** for third-party readers. Today they live in
  Bardcast's state (D1 database). When another atproto app needs to read a campaign, Bardcast
  serves them as the repo host for its own DID in that space (Antiphony's cross-repo design,
  Phase 3).

The engine's original requirements from 2026-06-24 (headless users, prompt visibility scoping, a
DID-trusting auth adapter) were met by Antiphony v0.2.0 and are no longer tracked here.
