# Bardcast ↔ Antiphony: identity, ownership and visibility

How Bardcast relates to the call/response engine (**Antiphony**). Updated 2026-10-11, after a
design review across Antiphony, Vox Pop and Bardcast. The platform side is in Antiphony's
[`specs/atproto-authority-model.md`](https://github.com/bbthorson/antiphony/blob/master/specs/atproto-authority-model.md)
(D1, D2, D6, D8, replaced in part by `audio-service-and-groups.md`) and
[`specs/cross-repo-design.md`](https://github.com/bbthorson/antiphony/blob/master/specs/cross-repo-design.md).

## Calling Antiphony

Antiphony is a **headless** store for AT-Protocol-shaped audio posts. It holds no user data and
does no user sign-in: AT-Proto OAuth is Bardcast's job (`@bbthorson/atproto-cf-auth`).

- **One credential: AT Protocol ES256 signed service-auth JWTs.** Bardcast authenticates every
  XRPC call with `Authorization: Bearer <jwt>`, signed per request with its P-256 key
  (`ANTIPHONY_SERVICE_AUTH_KEY`), `iss: BARDCAST_DID`, `aud: ANTIPHONY_SERVICE_DID`, and
  `lxm` bound to the called XRPC method (`@antiphony/client` `0.5.0`). That also establishes its
  tenancy (`originAppId`). Static `ANTIPHONY_SERVICE_TOKEN` bearers are retired.
- **The acting player is asserted per request.** Writes carry `X-Antiphony-Acting-Actor` and
  `X-Antiphony-Acting-Actor-Did`, both the player's DID. Antiphony stamps it on the post as
  `authorId` / `authorDid`. This is how every post is tied to its player.
- **One post record.** `dev.antiphony.audio.post`: no `reply` makes it a prompt, a `reply`
  (root and parent StrongRefs) makes it a reply. Audio is uploaded first
  (`dev.antiphony.audio.uploadAudio`), then referenced as a `dev.antiphony.embed.audio`.
- **One way in.** Bardcast reaches Antiphony only through `@antiphony/client` behind the
  `AntiphonyGateway` port (`services/orchestrator/src/adapters/antiphony-gateway.ts`). The client
  imports the canonical codecs and NSIDs from `@antiphony/shared`.

## Who keeps what

**Decided 2026-11-01** (Antiphony's [`specs/audio-service-and-groups.md`](https://github.com/bbthorson/antiphony/blob/master/specs/audio-service-and-groups.md)): **members own what they write, and work Bardcast
generates belongs to the table.** A standalone campaign runs directly in a campaign space under
`BARDCAST_DID` (`did:web:bardcast.app`). When a table wants to share identity and membership across
multiple campaigns (or carry the group across apps), it can optionally link an Atmosphere Group
(`org.atgrp.*`, `campaign.groupDid`) with its own DID, with each campaign as a space under that
table's DID.

| Records | `at://` authority | Author segment (in a space) | Kept by |
| :--- | :--- | :--- | :--- |
| A DM's campaign prompts | the table's DID, in the campaign's space | the DM's DID | the DM |
| A player's campaign replies | the table's DID, in the campaign's space | the player's DID | the player: if they delete one or leave, it goes |
| Chapters, seats, the action log, state events | the table's DID, in the campaign's space | the table's DID | the table, including after a player leaves |
| Character-creation recordings | the player's DID, in their personal space | the player's DID | the player |
| The character: profile, sheet versions, voice profile | the player's own DID, in their own repo | — | the player |

- **Chapters belong to the table.** Bardcast writes and renders them in the players' cloned voices,
  and they stay when a player leaves. The join flow must say so before a player takes a seat.
- **Hosting moves; URIs don't.** Most players' PDSes can't hold space records yet, so their replies
  and creation recordings are hosted for them (by Antiphony, or Bardcast for its own collections)
  and served only to Bardcast. Once a player's PDS supports spaces, Bardcast writes the same
  records there with their OAuth session, and the URI and CID stay the same. (That assumes the
  space URI format has settled first: it may change before the Spaces public beta, see
  `docs/spaces-beta-readiness.md`.)
- **A deleted reply a chapter used** leaves a dangling reference in the action log; the chapter
  stays.

**What the code does today.** Player authorship is built (2026-11-01). Each Antiphony post names
its author segment with `spaceAuthor`, and the `AntiphonyGateway` port makes every call site
choose:

| Post | `spaceAuthor` | Author segment |
| :--- | :--- | :--- |
| A DM's campaign prompt (`use-cases/publish-prompt.ts`) | `actor` | the DM's DID |
| A player's campaign reply (`app.ts`) | `actor` | the player's DID |
| A player's answer in character creation (`use-cases/creation.ts`) | `actor` | the player's DID |
| The narrator's question in character creation | `authority` | Bardcast's DID |

This needs Antiphony 0.10.1. An older one ignores the field and would seal Bardcast's DID in the URI
instead, so the client reads every member's post back and refuses one without the member's DID
(`SPACE_AUTHOR_IGNORED`). Not built yet:

- **The authority is still Bardcast's DID** in every Antiphony URI. Standalone campaigns run
  directly under `BARDCAST_DID` (`did:web:bardcast.app`). Tables running multiple campaigns (or
  wanting portable cross-app identity) can optionally link an Atmosphere Group DID
  (`campaign.groupDid`, `org.atgrp.*`, `https://tangled.org/atmospheregroups.org/spec`) and
  resolve/join/leave/confirm membership through `GroupHostGateway`; creating groups (`prompt=create`)
  and provisioning campaign modality spaces under the group DID wait on group-account OAuth support.
- **Creation recordings are still in a space under Bardcast's DID**, not one under the player's.

## Visibility

Every recording goes into a space (`packages/domain/src/spaces.ts`): a campaign's prompts and
replies in `campaignSpace(campaignId)`, a player's creation recordings in `playerSpace(did)`.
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

Decided 2026-12-23, not built. **Antiphony should hold the audio, not the space.** Today Bardcast owns
each campaign's space and decides who gets in, but Antiphony hosts it, because recordings were the first
thing to go in one. Don't build anything new that depends on Antiphony hosting it.

| | Today | Where it's going |
| :--- | :--- | :--- |
| Owning the space, deciding who gets in | Bardcast | Bardcast |
| Hosting it | Antiphony | Bardcast |
| Recordings and episode audio | Antiphony | Antiphony |
| Records Bardcast writes (seats, actions, chapters, episode posts) | Bardcast's database; episode posts at Antiphony | Bardcast. One author's records in a space should come from one server, so the episode posts move with the rest |
| Records members write | hosted for them at Antiphony | the member's own PDS, once it can hold them |

Two things come first:

1. **Questions the DM asks several players but hears alone** put their answers in the campaign's space,
   and only Bardcast's own routes hide them (`use-cases/space-access.ts`). Split them into a whisper per
   player before anyone else can read the space.
2. **A reader.** It changes nothing for players until another app reads campaigns, or their own
   providers can hold their replies.

## Open

- **Hosting Bardcast's own campaign records** for third-party readers. Today they live in
  Bardcast's state (D1 database). When another atproto app needs to read a campaign, Bardcast
  serves them as the repo host for its own DID in that space (Antiphony's cross-repo design,
  Phase 3).

The engine's original requirements from 2026-06-24 (headless users, prompt visibility scoping, a
DID-trusting auth adapter) were met by Antiphony v0.2.0 and are no longer tracked here.
