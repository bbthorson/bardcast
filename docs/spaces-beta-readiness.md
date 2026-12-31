# AT Protocol Spaces

## Where it stands (2026-12-24)

[Spaces went live](https://atproto.com/blog/the-spaces-public-beta-is-now-live) on 2026-12-01, on
Bluesky's PDSes and most others. **Bardcast uses real ones for character-creation recordings** ("The
player's own space" below). Its other spaces are private storage at Antiphony with space-shaped URIs under
Bardcast's DID:

- `https://bardcast.app/.well-known/did.json` names Antiphony as Bardcast's space host, but Antiphony
  answers 404 to every `com.atproto.space.*` method tried (`getSpace`, `listWriters`,
  `authorizeSpaceSync`, `getRepo`, `getBlob`, `notifyRepoUpdate`). No other app or PDS can reach them.
- `checkAccess` is live and answers, but nobody calls it.

In real Spaces each person's records stay on their own PDS. The authority decides who gets in; it can't
delete anyone's records. Spaces are private, not encrypted: a member's PDS, and any app a member lets
in, can read what the member can.

**Don't detect support with `pdsServesMethod`.** It asks `community.lexicon.service.describe`, which
Bluesky's reference PDS doesn't serve, so it says no even where spaces work. Ask for a space scope as a
conditional scope with no `when` test: a server that doesn't know it answers `invalid_scope`, and the
sign-in is asked again without. Read the granted scope before relying on it.

### What's next

1. **Publish the space type** (`lexicons/app/bardcast/space/player.json`), so the sign-in page names it "Your
   Bardcast recordings" instead of `app.bardcast.space.player`. It works without ("Publishing our lexicons").
   The same goes for `space/campaign.json` and `space/whisper.json`.
2. **Leaving a campaign.** What players say in one is saved in their own accounts since 2026-12-24, in a space the DM's
   account owns. What happens to it when they leave is decided, not built: [`campaign-recordings.md`](campaign-recordings.md).

Vox Pop (`phonicfactory/vox-pop`) is ahead of us and worth copying. For a group-hosted reply it:
uploads the audio to Antiphony with `remoteSpace`, writes the record on its host with
`com.atproto.space.createRecord`, then calls `dev.antiphony.audio.registerPost` with
`bytesFrom: "upload"`, so Antiphony transcribes audio whose record it doesn't hold
(`apps/vox-pop-api/src/lib/atmosphere-groups/`). Its test against a real group host
(`docs/atmosphere-groups-spike-2026-12.md`) didn't cover members' own PDSes or audio kept in a space;
ours below did. It also found that:

- losing access shows up when you write, not when the session refreshes;
- a policy that grants nobody `read` can't be opened later;
- a group host doesn't need the space type published, but a member's PDS does to grant a scope that
  doesn't name its collections.

### The player's own space

What a player says while making a character goes in a private space (`app.bardcast.space.player`) in their own
account, with them as its authority and nobody else let in (`com.atproto.personalspace.policy`). The narrator's
questions are still at Antiphony. What players say in campaigns goes in a different space (`campaign-recordings.md`).

- **Asking:** `PLAYER_SPACE_SCOPE`, at every sign-in, dropped if the provider refuses it.
- **Saving** (`use-cases/own-space.ts`): the audio is uploaded, a `dev.antiphony.audio.post` record is made with the
  question as its title, and Antiphony reads and transcribes it on a one-minute delegation token
  (`dev.antiphony.audio.registerPost`).
- **If it can't:** no permission, no session or no spaces, and the recording is kept with Antiphony as before. If
  something breaks partway, the same, after taking it back out of the account; whoever runs Bardcast is told.
- **Which is which:** a recording's URI says whose space it's in (`inSpaceOf`). Earlier ones stay where they are.
- **Deleting:** throwing away an unfinished character deletes its recordings from the account and from Antiphony. If a
  player deletes one themselves, Antiphony's copy goes once it has seen it gone twice, an hour apart: the Worker
  hands it a fresh token for each space hourly (`recheckSpaces`). That needs the player's sign-in, so after
  they sign out, the copy stays until they're back.
- **The space is found by its type, never a fixed key.** A deleted space leaves a tombstone, and its key can't be used again.

### Trying it on a real account

`npm run dev:space-test` opens a page on your machine (`services/orchestrator/src/space-test/`). Sign in with
a spare account on its provider's own page and record a few words. It makes a private space in that account,
saves the recording there, checks who can open it, and deletes it all. It uses its own space type,
`app.bardcast.space.playerTest`, so nothing Bardcast keeps is touched.

- **A second account** can try to open the recording: sign out before deleting it, and sign in as them.
- **Antiphony** reads the recording from the account on a delegation token, and transcribes it, only if
  `ANTIPHONY_SERVICE_AUTH_KEY` is set when you start it: the key the live Worker signs with.

**It works.** On 2026-12-24, on real Bluesky accounts and from a phone: saving, reading back, refusing anyone not
signed in, Antiphony reading and transcribing the recording from the account, and deleting. Refusing a second
signed-in account has only been seen against the reference PDS (0.7.3), run locally. That day it ran online, as a
Worker of its own that the live one signed for (#87); both are gone. What it showed:

- A space scope that names its collections is granted without the space type being published. Only a scope
  that leaves them out needs the lexicon.
- The PDS may write the granted scope differently from how it was asked: the reference PDS adds `authority=<their DID>` to
  a space scope that leaves it out. Check a grant with `grantsScope` (`@phonicfactory/atproto-cf-auth`), not by its text.
- Uploading takes a `blob:audio/*` scope besides the space's.
- The PDS works out the type of a blob itself: a browser's `audio/webm` recording comes back as `video/webm`.
  Antiphony goes by the bytes, so it takes it.
- Antiphony keeps its own copy of the audio while a recording is registered. Deleting one from the account isn't
  enough: call `unregisterPost` too. The transcript goes at once and the audio at its next hourly cleanup, and
  `getRemotePost` answers 410 from then on.
- Deleting the record deletes the recording. Deleting a space doesn't delete the records in it, so delete those first.

### Publishing our lexicons

`app.bardcast.character.profile` and `.sheet` are the only records we write publicly, so they're the only
ones to publish for now. Campaign lexicons wait until those records leave our database. Published schemas
can only change in compatible ways, so check with `goat lex breaking` before editing one.

1. DNS on `bardcast.app` (each NSID group needs its own record; `_lexicon.bardcast.app` doesn't cover it):
   `_lexicon.character` TXT `"did=did:plc:icfdthuqn7ukvstgs6zeyjrn"`, the `@bardcast.app` account.
2. Signed in as that account, with an app password in `GOAT_USERNAME` / `GOAT_PASSWORD`:

   ```bash
   go install github.com/bluesky-social/goat@latest
   goat lex publish lexicons/app/bardcast/character/profile.json lexicons/app/bardcast/character/sheet.json
   goat lex resolve app.bardcast.character.sheet
   ```

The player's space type, `lexicons/app/bardcast/space/player.json`, is published the same way, after a
`_lexicon.space` TXT record with the same value.

## Getting ready for the beta (November 2026)

The rest of this page is the record of that work. Where it disagrees with the above, the above is right.

The Spaces public beta starts on **2026-12-01**. That day the reference PDS and Bluesky's PDS
fleet switch to the November 12 protocol, and earlier alphas stop working with them. This page
records what Bardcast had to do for it. It was first audited on 2026-11-14 and redone on
2026-11-22, against Antiphony contract `0.10.9` / `@phonicfactory/antiphony-shared` `0.14.1` and the
`0.0.0-spaces-alpha-20261117141222` packages. Sources: the
[announcement](https://atproto.com/blog/getting-ready-for-the-spaces-public-beta), the protocol's
[November 12 migration prompt](https://github.com/bluesky-social/atproto/blob/permissioned-data/alpha-migrations/prompt-11-12-26.md),
Antiphony's `specs/spaces-beta-readiness.md` (its name table, and plan step 5 for tenants), and
the reference PDS at the alpha pin (`space-policy/manager.js`, for how a host calls
`checkAccess`).

## Who does what

- **Antiphony holds Bardcast's audio.** Bardcast reaches spaces through Antiphony's REST API
  (`packages/antiphony-client`): it puts spaces (`PUT /api/v1/spaces/{type}/{skey}`, with
  `managing-app` read and write policies), uploads audio into them, and posts prompts and
  replies with `spaceAuthor`. Antiphony mints the space URIs. The names `readPolicy`,
  `writePolicy` and `managing-app` are Antiphony's own and never reach a PDS, so those calls
  are unchanged.
- **Bardcast is the managing app of its spaces.** It answers
  `com.atproto.managedspace.checkAccess` for a space host (below).
- **Sign-in** (`@phonicfactory/atproto-cf-auth`) asks for the scopes in
  `services/orchestrator/src/adapters/atproto/scopes.ts`. No space scope is asked at an ordinary sign-in.
- **Bardcast doesn't** create spaces on a PDS or group host, add or remove members, mint
  delegation tokens, register remote posts, or read space records itself.

## Checklist (2026-11-22)

| Item | Result |
| :--- | :--- |
| `simplespace.checkUserAccess` → `managedspace.checkAccess` | **Built.** Bardcast never served the old method. It now serves `GET /xrpc/com.atproto.managedspace.checkAccess?space=&repo=&clientId=`, which answers `{ read, write }` (below). |
| `putMember` / `removeMember` → `memberspace.putMembers` / `removeMembers` | Not used. Bardcast manages no member lists. |
| Space type declarations: `name` → `title` | None exist. There's no space type lexicon in `lexicons/` yet (`NSID_ROOT` is now `app.bardcast`). |
| Named OAuth scopes: `type` → `spaceType` | No named scope existed: the members scope was positional. **Scopes are now built with `@atproto/oauth-scopes`** (`RepoPermission`, `RpcPermission`, `SpacePermission`), and `scopes.test.ts` checks each one parses and grants exactly what Bardcast needs. The library writes the members scope in canonical form, `space:fyi.opensocial.members?authority=*&collection=fyi.opensocial.acceptance`, which drops the defaults (`skey=*`, the four actions). It grants the same as before, but the string differs, so a player signing in on a spaces PDS is asked to consent again. The library refuses `space?type=…` outright. |
| Policies on creating spaces | Bardcast sends no policy to a PDS. Its Antiphony spaces keep `readPolicy` / `writePolicy` (Antiphony's API). When Bardcast creates a space on a group host, use `com.atproto.managedspace.policy` with `managingApp: managingAppRef(BARDCAST_DID)` (`{did}#bardcast_spaces`, `packages/domain/src/spaces.ts`). |
| Error names (`InvalidSpaceMac`, `AccountNotAuthorized`, `NotAuthorized`) | None of the old names appear. `checkAccess` answers `NotAuthorized` when the caller isn't the space's authority. |
| `@atproto/*` packages | **Added, pinned exactly to `0.0.0-spaces-alpha-20261117141222`:** `@atproto/syntax` (domain, orchestrator), `@atproto/oauth-scopes`, `@atproto/crypto`, `@atproto-labs/did-resolver` (orchestrator). Bardcast never used `AtUri.makeSpace` or `createSpaceToken`. `space-uri.ts` builds with `SpaceRef#recordUri` now. The stable ones Bardcast already had stay on their exact stable pins, because they don't touch spaces: `@atproto/common-web` (TIDs), `@atproto/lex-cbor` (`cidForLex`, whose output is sealed into sheet versions), `@atproto/oauth-client` (tests). So do the transitive ones under `atproto-cf-auth` and `pinakes`. No Dependabot or Renovate config exists to guard the alpha pins. |
| Space URIs | **Parsing moved onto `@atproto/syntax`**, and the one parse that a response field could replace now uses the caller's space (below). |
| Remote posts on a delegation, `#atproto_kem` fallback | Not used. Bardcast registers no remote posts (below). |
| Alpha infrastructure | Nothing in the repo points at an alpha PDS or `spaces-alpha.host.bsky.network`. Bardcast has no tables as groups yet, so no group lives on any host. Production D1 wasn't inspected from here. |

## Bardcast as managing app: `checkAccess`

A space whose policy is `com.atproto.managedspace.policy` names its managing app as
`managingApp`, a `did#serviceId`. Its host resolves that service's endpoint from the DID document
and calls `GET {endpoint}/xrpc/com.atproto.managedspace.checkAccess`. The call carries service
auth signed with the space authority's `#atproto` key (`iss` = the space's DID), with
`aud` = the `managingApp` string and `lxm` = `com.atproto.managedspace.checkAccess`.

- **Route:** `services/orchestrator/src/app.ts`. **Decision:** `use-cases/space-access.ts`. **Service auth:**
  `adapters/atproto/service-auth.ts` behind the `ServiceAuthVerifier` port. It follows
  `@atproto/xrpc-server`'s `verifyJwt` (which pulls in an Express server, so it isn't used), and
  also refuses a token with no `exp`.
- **Answers:** a campaign's DM and party may read and write its space, and a player may read and write
  their own. Without `repo` (public reads), and for a space Bardcast isn't the authority of or
  doesn't know, the answer is `{ read: false, write: false }`. `clientId` is not checked.
- **Only the space's authority may ask** (`iss` must equal the space's DID): 403 `NotAuthorized`.
- **A failure is never a denial.** Bad service auth answers 401. A store or DID-resolution
  failure answers 500 `InternalServerError`. The host reports either as `UpstreamFailure`, and so
  does a timeout (the reference PDS waits 10 seconds). Only a 200 is an answer.
- **Off until configured.** With no `BARDCAST_DID` (Worker var), the method answers 501
  `MethodNotImplemented`. `wrangler.jsonc` now routes `/xrpc/*` to the Worker.
- **Nobody calls it yet.** Antiphony hosts Bardcast's spaces and doesn't call back for a tenant's
  own reads (its `specs/spaces.md`: "Reads through the tenant need no callback"). No space on a
  PDS names Bardcast as `managingApp`. It's ready for the first one.

### Bouncer answers for campaigns' spaces

Since 2026-12-30, a space made in a DM's account names Bouncer (`BOUNCER_DID`, `#bouncer`) as its managing app, so the DM's PDS asks
Bouncer and not Bardcast. Bardcast still decides: `whoMayUse` (`use-cases/space-access.ts`) says who reads and who writes, and
`use-cases/access-changes.ts` tells Bouncer whenever somebody joins or leaves or a space is made. The party writes and doesn't read.

- **If Bouncer can't be told,** the campaign is written down (`access_changes`), whoever runs Bardcast sees a failure, and it's tried again
  every 15 minutes. Until then a player who has left could still save in the campaign's space, though never read it, and use their own
  private one. Bardcast's own pages shut them out at once.
- **Spaces made before this** still name Bardcast, so its `checkAccess` stays. It answers from the same `whoMayUse`.
- Spaces at Antiphony aren't Bouncer's: Antiphony asks nobody.

To turn on Bardcast's own `checkAccess`, `BARDCAST_DID` is set to `did:web:bardcast.app` in `wrangler.jsonc`, and the Worker
serves `GET /.well-known/did.json` directly (publishing `#atproto` derived from
`ANTIPHONY_SERVICE_AUTH_KEY`, `#atproto_space_host`, and `#bardcast_spaces`):

```json
{ "id": "#bardcast_spaces", "type": "BardcastManagingApp", "serviceEndpoint": "https://{Bardcast's origin}" }
```

The service's `type` isn't read by the reference PDS, which matches on `id` alone.

## Space URIs

Adopted in the Spaces public beta: `at:space/{spaceDid}/{spaceType}/{skey}/{authorDid}/{collection}/{rkey}`
(Antiphony contract `0.11.0` / `@phonicfactory/antiphony-shared` `0.16.0+`). Bardcast updated `space-uri.ts` and
its test fixtures to `at:space/…` and graduated the four Spaces packages off `0.0.0-spaces-alpha-*`
onto their stable releases (`@atproto/syntax` `0.8.0`, `@atproto/oauth-scopes` `0.6.0`,
`@atproto/crypto` `0.5.9`, `@atproto-labs/did-resolver` `0.4.0`).

Every read and build of a record URI is in `packages/domain/src/space-uri.ts`, which goes through
`@phonicfactory/atproto-cf-auth/spaces` (ours, for every app) and `@atproto/syntax` instead of splitting strings, and explicitly rejects the
retired `at://{authority}/space/…` spelling. Where each use stands:

| Where | What it reads | Now |
| :--- | :--- | :--- |
| `antiphony-client` `createReply` | The prompt's space, to upload the reply's audio there | **Changed:** the caller names the space (`campaignSpace(campaignId)` in the reply route, `playerSpace(did)` in creation). `spaceOfUri` is gone. |
| `antiphony-client` `assertAuthorSegment` (`SPACE_AUTHOR_IGNORED`) | The author segment of a post Bardcast just made | Still read off the URI, through `@atproto/syntax`. **Can't change:** Antiphony's post view has `authorDid` (who recorded it) but no field for the author segment (contract 0.10.9). If the format changes before Bardcast bumps the pin, this throws for every member's post. That's loud, and acceptable while nothing is kept. |
| `antiphony-client` `postIdFromUri` (`getPost`, `listReplies`, `playbackUrl`) | The rkey, which is the Antiphony post id | Through `@atproto/syntax`. **Not changed:** the rkey is the last segment in both forms, and stored prompts keep only the URI, not the post id. |
| `domain` `AtUri` schema (`isRecordUri`), and the reply route's `promptUri` check | Whether a string is a record URI | A space URI must parse with `@atproto/syntax`; a flat one must too, or be a local placeholder (below). Two test fixtures that weren't valid space URIs (a non-NSID space type, a missing skey) were corrected. |
| Store: `prompts` and creation rows (JSON), the reply route's `antiphonyPromptUri === promptUri` lookup, the ingest dedupe | Antiphony URIs held as opaque strings and compared for equality | **Not changed.** Nothing parses them, and an equality check doesn't care about spelling as long as nothing old is kept. |
| `sheet_versions.uri`, `campaign_actions.uri` (`TEXT PRIMARY KEY`); `Campaign.party`; chapter and action `campaign` fields | Flat placeholders spelled by hand: `` `at://${repo}/${collection}/${rkey}` ``, `` `at://${did}` ``, `` `at://${campaignId}/…` `` | **Not changed, and can't move to `@atproto/syntax` as they are.** A campaign id like `campaign.1a2b3c4d` isn't a valid handle (its last label starts with a digit), so the library refuses them. `isRecordUri` still accepts them as local placeholders, never for anything shaped like a space. They become real URIs when seats, actions and chapters are written to the campaign's space. Build them with `spaceRecordUri` then. |

## Remote posts (step 4 of the migration brief)

*Since 2026-12-24 it does, by the first path below, for character-creation recordings.* At the time:
Bardcast doesn't register remote posts: nothing calls `PUT /api/v1/remote-posts`, mints
`com.atproto.space.getDelegationToken`, or uploads with `remoteSpace`. Every Bardcast recording
is a post Antiphony hosts, so there's no fallback to add yet. When members' records move to
their own PDSes (below), registration needs both paths:

1. Mint `getDelegationToken` from a member's session right before `PUT /api/v1/remote-posts` with
   `uri`, `cid` and `delegationToken`. The token is single use and lasts 60 seconds.
2. On `422 REMOTE_RECORD_INVALID` naming `#atproto_kem` (a writer whose PDS isn't upgraded),
   push instead: `POST /api/v1/audio/upload` with `remoteSpace` (the space ref), then
   `PUT /api/v1/remote-posts` with `uri`, `cid` and `record`. A pushed record's deletion is
   Bardcast's to send (`deletionCheck: "tenant"`).

It also needs space read scopes for `app.bardcast.space.*`, which wait on publishing the space type lexicons.

## `opensocial.fyi` (checked read-only, 2026-11-22)

Unauthenticated `GET`s only. A known procedure answers "Incorrect HTTP method"; an unknown method
answers `501 MethodNotImplemented`. Nothing was written.

| Method | Answer | |
| :--- | :--- | :--- |
| `com.atproto.memberspace.putMembers`, `removeMembers` | 400, expects POST | **New names served** |
| `com.atproto.space.authorizeSpaceSync`, `space.createSpace` | 400, expects POST | **New names served** |
| `com.atproto.space.getDelegationToken`, `space.getSpace` | 400, missing `space` | Served |
| `com.atproto.memberspace.putMember`, `removeMember` | 501 | **Old names gone** |
| `com.atproto.space.getSpaceCredential`, `simplespace.createSpace` | 501 | **Old names gone** |
| `fyi.opensocial.createSpace`, `provisionGroup` | 400, expects POST | Served |

So the host has moved to the November 12 protocol since 2026-11-14. Its `describeServer` still
reports `spacesAlpha: true`. Whether `fyi.opensocial.createSpace` takes the new policy objects
can't be told without creating a space, which wasn't done.

## Where Bardcast assumes a record lives with the space's authority

From 2026-12-01, members' records can move to their own PDSes as those PDSes gain Spaces
support (Antiphony's `audio-service-and-groups.md` step 7). Not built. These are the places
that assume a space record is hosted with the authority (Antiphony, under Bardcast's DID), for
planning that move:

- **`antiphony-client` `createPrompt` / `createReply`.** Every prompt and reply, a member's included, is
  a post Antiphony hosts (`POST /api/v1/posts` with `spaceAuthor: "actor"`). A member's record
  on their own PDS is written there through their session, then registered as a remote post (above).
- **`listReplies` and `getPost`** (`antiphony-gateway.ts`: `listReplies`, `playbackUrl`, and through them
  `ingest-replies.ts` and `creation.ts` `transcriptOf`). They read hosted posts by post id. Remote
  replies are read with `getRemoteThread` / `GET /api/v1/remote-posts`, keyed by URI.
- **`postIdFromUri`.** It takes the rkey to be Antiphony's post id, which holds only for hosted posts.
- **`assertAuthorSegment`.** It assumes Antiphony seals the URI, which it won't for a record written
  on the member's PDS.
- **`ensureSpace` (`PUT /api/v1/spaces`).** It assumes the space is Antiphony's under Bardcast's DID. A
  table's campaign modality space on an Atmosphere Groups host (`org.atgrp.*`) uses `org.atgrp.policy`
  (`campaignGroupPolicy` in `packages/domain/src/groups.ts`), or `com.atproto.managedspace.policy` if
  hosted on a managed-space host.
- **`checkSpaceAccess`.** Now recognizes both `BARDCAST_DID` and a campaign's linked `groupDid`
  (`org.atgrp.*` table DID) as valid campaign space authorities.
- **`sheets.ts`, `actions.ts`.** Their seat and action URIs are flat placeholders under the campaign id.
  They become records in the table's repo, in the campaign's space.
- **Scopes.** The group scopes target Atmosphere Groups (`org.atgrp.*`: `requestJoin`,
  `cancelJoinRequest`, `leaveGroup`, `org.atgrp.meta/self` read, and `org.atgrp.confirmation` in
  `org.atgrp.members/self`). There are no space scopes for `app.bardcast.space.*` yet, so Bardcast
  can't write to a player's repo in a campaign/player space until those type lexicons are published.

## Still open

- **Join consent (done):** `apps/web/src/screens/JoinInvite.tsx` now states that chapters stay
  with the table when a player leaves.
- **Turn on `checkAccess` (done):** `BARDCAST_DID` is set to `did:web:bardcast.app` in
  `wrangler.jsonc`, and `https://bardcast.app/.well-known/did.json` publishes `#atproto`,
  `#atproto_space_host`, and `#bardcast_spaces`.
