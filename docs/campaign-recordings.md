# Where campaign recordings live: options

**Status:** both recommendations agreed on 2026-12-24. Saving answers and secrets in the campaign's space is built (steps 1
and 2 of "What building A involves"), and so is leaving a campaign (step 3).

**Changed since (built 2026-12-25):** the campaign's space holds only what the whole table may hear. Secrets and answers only
the DM hears go in a private space for each player, also in the DM's account, and the DM's questions are in the DM's account
too, not at Antiphony. See [`play.md`](play.md), "Spaces". What's below is how the first version was decided. A campaign
started before then keeps its older secrets in its own space, so that space must never be opened to the party.

What a player says while making a character is saved privately in their own account. This page is how what they say in a
campaign (answers to the DM, secrets) came to be too, and what happens to it when they leave.

## The short version

**Decided: the DM's account owns a private space for each campaign, and Bardcast is let in to read it.** Players'
answers are saved in their own accounts, as part of that space. The party hears them through Bardcast, as today.

The two decisions:

1. **Whose space do answers go in?** The DM's (option A), with only the DM and Bardcast able to read it.
2. **What happens when a player leaves?** The table can't hear their answers any more, the recordings stay
   in their account, and chapters already told stay with the campaign.

It was a cheap time to choose. A recording's address names the space it's in, so moving one later means saving it again.
Bardcast's campaigns and unfinished characters were cleared on 2026-12-24, so there's nothing to move.

## Decision 1: whose space?

Every space has one owner, an account, whose server decides who gets in. In all four options the recording itself is saved
in the player's account, only the player can delete it there, and Antiphony keeps a working copy to transcribe and play.
What changes is who can reach the original.

| | A. The DM | B. The player | C. `@bardcast.app` | D. A group account per table |
| :--- | :--- | :--- | :--- | :--- |
| Who can read the originals | The DM and Bardcast, and the party if we choose | The player | Bardcast, and whoever it lets in | Whoever the group's roles allow |
| New permission for players | Yes: saving into campaign spaces, whoever owns them | None | Yes: saving into Bardcast's campaign spaces | Yes: the same as A, for any group |
| New permission for DMs | Yes: making campaign spaces | None | None | An admin's approval of Bardcast |
| What it depends on | The DM signing in to start the campaign | Each player's sign-in | Bardcast staying signed in to one account | A group host |
| If the owner goes away | That campaign needs a new space | Only their own answers are affected | Every campaign is affected | The group can move to another host |

### A. The DM's account (chosen)

- **It matches the table.** The DM starts the campaign, invites people and already hears every answer, secrets included.
- **Bardcast is let in as itself.** It has its own identity (`did:web:bardcast.app`) and key, which is enough to ask for a pass:
  no account or sign-in needed. Checked on 2026-12-24 with the same kind of identity against the reference PDS: refused before being
  let in, and able to read the record and the audio after.
- **Bardcast can also be the doorkeeper.** The space names Bardcast as its managing app, so the DM's server asks
  Bardcast's `checkAccess` who may come in. Joining and leaving then don't need the DM to be signed in.
  Tried on two real Bluesky accounts on 2026-12-24, and it works ("Tried on real accounts" below).
- **Only the DM and Bardcast should be able to read it.** Bardcast clones voices from these recordings. If the whole party
  could read the space, any app one of them signs in to could download everyone's original audio. This also means one space
  holds everything: what only the DM may hear is never readable by the party, so no extra spaces for secrets.
- **The cost:** a wider permission for players, because DMs differ. It should allow saving and deleting in Bardcast's campaign
  spaces, whoever owns them, and nothing else.
- **If the DM deletes the space or their account,** the recordings stay in the players' accounts, but Antiphony drops its copies
  once it has seen the space gone twice, an hour apart, and then the table can't hear them. New answers stay with Antiphony. Handing the campaign to another DM would mean a new space for new answers.

### B. The player's own space

Where character-creation recordings already go. It needs no new permission and is the least work, but nothing ties a player's
answers to the campaign, and Bardcast can only read or recheck them while that player is signed in. It was recommended here
before we knew Bardcast could be let in to a DM's space as itself.

### C. A campaign space owned by `@bardcast.app`

Players would allow one known owner, but every campaign would hang on Bardcast staying signed in to one account, and the
table's recordings would sit under the app and not under anyone at the table.

### D. A group account for each table

The fullest version, and what `integration-with-core.md` plans for tables that want one membership across apps. It's too
much to ask of friends starting a first campaign, and creating groups waits on work we haven't done. It can
stay optional.

### Not offered: Bardcast running its own space server

`integration-with-core.md` ("Who should host what") had Bardcast hosting campaign spaces itself. That's a server to write
and keep running, and none of these need it. Recommended: drop it.

## Decision 2: when a player leaves

This is what "Leave this campaign" does (`use-cases/leaving.ts`), and "Remove" in the DM console.

**What Spaces can and can't do.** Checked on 2026-12-24 against Bluesky's own server software, run locally, with Antiphony's
code doing the reading, in a space with a member list:

- A removed player can't get back in to read.
- **Everyone else let in can still read what the removed player left there.** Removing someone doesn't take back their recordings.
- The space's owner can't delete a player's recording. Only the player can.
- Deleting the whole space shuts everyone out, but the recordings stay in each player's account.

So whichever option we pick, what the table hears after someone leaves comes down to what Bardcast does.

| | Recommended | Why |
| :--- | :--- | :--- |
| Their answers, at the table | Not played or shown to the DM or party any more | It's their voice, and it matches the 2026-11-01 decision that a player's replies go when they do |
| Antiphony's copies of those answers | Deleted | Nothing plays them any more |
| The recordings in their account | Kept, with a "delete them too" choice when leaving | They belong to the player, so removing them should be their call |
| Chapters already told | Stay | Players are told this before they join |
| Chapters told afterwards | Don't use their answers or cloned voice | Same reason |
| Their character and voice clone | Unchanged | They belong to the player, not the campaign |

**If the DM removes someone:** the same, and Bardcast tells the player their recordings are still in their account.
**If the campaign ends:** nothing is deleted. The party can still listen.
**If a player deletes one answer:** it goes from the table too. Chapters that used it stay.

An answer that was kept only by Antiphony, because the account couldn't take it, has no copy in the player's account. Leaving
would delete the only one, so Bardcast should say so first.

## What building A involves

1. **Built: the `fetch_redirect_error` compatibility flag** in `wrangler.jsonc`. Without it, looking up an account's DID
   fails on Cloudflare (`AtprotoServiceAuthVerifier`), so the live `checkAccess` would answer 500 to every real request.
2. **Built: answers and secrets saved in the campaign's space** (`use-cases/campaign-space.ts`).
   - Sign-in asks everyone for one new permission, and whoever may host for another, and drops them if the provider doesn't
     know them. A campaign whose DM can't have a space, and any player whose account can't save to it, stays with Antiphony.
   - Starting a campaign makes its space in the DM's account, keyed by the campaign (`campaign.space`). If it can't yet, asking a
     question tries again. `checkAccess` answers for it: read for the DM and Bardcast, write for the party.
   - Antiphony reads each answer on a pass Bardcast signs itself.
   - **Bardcast keeps its own list of which answer belongs to which question** (`kept_answers`). For the rest, that comes from Antiphony's
     threads, which don't show a recording kept in someone's account next to a question Antiphony hosts.
   - "Your data" and the join page tell players that the DM's own apps can read what they save there.
3. **Built: leaving a campaign**, and removing a player, with the rules above (`use-cases/leaving.ts`).
   - They're out first, so nobody hears them from then on. Antiphony takes about twenty deletes a minute from all of Bardcast, so
     what it has to delete is written down (`to_forget`) and worked through every 15 minutes until it's done (`use-cases/forgetting.ts`).
   - Before anything happens, the dialog counts what's in their account and what only Antiphony has. "Delete them from my account
     too" is only ever the player's choice, and if their account can't be reached they stay in and can try again.
   - **What they keep in their account, the DM can still open there with another app**, because the DM's account owns the space. The dialog says so.
   - When the DM takes someone out, every invite to the campaign stops working, or an old link would let them straight back in. Somebody who
     left by themselves can come back on one. Back as the same character, they carry on where that character was; what they said before doesn't come back.
   - A chapter written before they left and voiced afterwards still has their lines, but not in their voice. The DM can edit them out.
   - Something they'd said that others replied to keeps its place in the chat, as when a recording is deleted. Under one of their
     answers to a question, the replies go with it.
   - The DM can't leave. A linked Atmosphere Group isn't touched: it may be shared with other campaigns.

The DM's questions stay with Antiphony, under Bardcast, for now. So do chapters, seats and the action log in Bardcast's own
database: those belong to the table, not to a player.

## Tried on real accounts

On 2026-12-24, from a phone, with one Bluesky account as the DM and another as a player. A temporary Worker stood in for
Bardcast, with its own `did:web`, key and `checkAccess`, using Bardcast's own code to check who was asking.

- The DM's account made a space naming the Worker as its managing app. Bluesky called `checkAccess` and followed the answer:
  the Worker was kept out while it said no, and let in once it said yes.
- The player saved a recording into the DM's space from their own account, on a permission for this type of space under anyone
  (`authority=*`). The type wasn't published.
- With the DM signed out, the Worker read the record and the audio from the player's account, byte for byte the same.
- The player couldn't open the space through an app, and nobody could get the recording without signing in.
- After the player deleted it, the Worker couldn't read either.

Two things to know when building it:

- **A player's provider doesn't ask before saving into someone else's space.** The DM's provider asks afterwards whether
  the player may write. Bardcast has to check the party itself, as it does now.
- **Antiphony wasn't part of this.** It has read a recording from a real account before, but not on a pass signed by Bardcast.
  Its own code has, against the reference PDS run locally, with the finished feature.

## What this changed

On 2026-11-01 we decided that a player's replies would live in the campaign's space, under the table's own account
(`integration-with-core.md`). Option A keeps that, with the DM's account standing in for the table's. A table that later wants
a group account can have one for new campaigns.
