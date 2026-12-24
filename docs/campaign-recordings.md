# Where campaign recordings live: options

**Status:** proposal, 2026-12-24. Nothing here is decided or built.

What a player says while making a character is now saved privately in their own account. What they say in a
campaign (answers to the DM, secrets) is still kept for them by Antiphony. This page is about moving those too.

## The short version

**Recommended: keep each campaign answer in the player's own private space**, the one their character-creation
recordings already use. Bardcast plays it to whoever may hear it, as it does today. Don't create a shared space for
the campaign until another app needs to read one.

Two decisions to make:

1. **Whose space do answers go in?** Recommended: the player's own (option A).
2. **What happens when a player leaves?** Recommended: the table can't hear their answers any more, the recordings stay
   in their account, and chapters already told stay with the campaign.

Now is a cheap time to choose. A recording's address names the space it's in, so moving one later means saving it again.
On 2026-12-24 Bardcast had one campaign, with no questions asked and no chapters.

## Decision 1: whose space?

Every space has one owner, an account, whose server decides who gets in. In all four options the recording itself is saved
in the player's account, only the player can delete it there, and Antiphony keeps a working copy to transcribe and play.
What changes is who can reach the original.

| | A. The player | B. `@bardcast.app` | C. The DM | D. A group account per table |
| :--- | :--- | :--- | :--- | :--- |
| Who can read the original | The player | The DM, the party and Bardcast | The DM and the party | Whoever the group's roles allow |
| Can other apps show the party's answers? | No | Yes, for anyone in the party | Yes, for anyone in the party | Yes, for anyone in the group |
| New permission for players | None | Yes, once: Bardcast's campaign spaces | Yes: campaign spaces owned by anyone, since DMs differ | Yes: the same, for any group |
| What it depends on | The player's sign-in | Bardcast staying signed in to one account | The DM's sign-in, and the DM staying | A group host, and an admin's approval |
| If the owner goes away | Only their own answers are affected | Every campaign is affected | The campaign's space goes with the DM | The group can move to another host |
| How much is new | Little: it's live for creation recordings | A signed-in app account, a space per campaign, more spaces for secrets | The same, plus changing DMs | The most: creating groups isn't built |

### A. The player's own space (recommended)

- **It's proven.** Saving, transcribing and deleting all worked on a real Bluesky account on 2026-12-24.
- **It protects voices best.** Bardcast clones voices from these recordings. In a shared space, any app that any party
  member signs in to can download everyone's original audio. Here only the player's own apps can. Someone at the table can still
  record what they hear, as they can today.
- **Secrets need nothing extra.** What only the DM may hear is already somewhere the party can't reach. A shared
  space would need another space for each player and the DM, as we have at Antiphony now.
- **The cost:** no other app can show a campaign's answers, because there's no shared place to read them. Nobody has
  asked for that yet. If they do, option B can be added then: new answers would go in the shared space, and older ones
  would need saving again while their player is signed in.
- **Another cost:** Bardcast needs the player's sign-in to notice that they deleted a recording themselves. With B it could
  use its own.

### B. A campaign space owned by `@bardcast.app`

The best choice if a campaign should be readable in other apps. `@bardcast.app` is a normal Bluesky account that can own
spaces, and Bardcast can already answer "may this person in?" (`checkAccess`), though it would have to accept this account as an
owner. Someone would have to sign Bardcast in to that account and renew it when it lapses; while it's lapsed, no new campaign could get a space.

### C. The DM's account

It matches "the DM's table", but the campaign then depends on one person's account. If they leave, delete it or sign
out for good, the space goes with them. Players would also have to allow Bardcast into campaign spaces owned by anyone.

### D. A group account for each table

The fullest version, and what `integration-with-core.md` plans for tables that want one membership across apps. It's too
much to ask of friends starting a first campaign, and creating groups waits on work we haven't done. It can
stay optional.

### Not offered: Bardcast running its own space server

`integration-with-core.md` ("Who should host what") had Bardcast hosting campaign spaces itself. That's a server to write
and keep running, and A and B both work without it. Recommended: drop it.

## Decision 2: when a player leaves

There's no way to leave a campaign in the app yet, so this also settles what that button does.

**What Spaces can and can't do.** Checked on 2026-12-24 against Bluesky's own server software, run locally, with Antiphony's
code doing the reading, in a shared space like B or C:

- A removed player can't get back in to read.
- **Everyone else can still read what the removed player left there.** Removing someone doesn't take back their recordings.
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

Two pull requests, in this order:

1. **Save answers and secrets in the player's space.**
   - Reuse `keepInAccount`, `readFromAccount` and `removeFromAccount` (`use-cases/own-space.ts`). Anyone whose account can't
     take a recording stays with Antiphony, as now.
   - **Bardcast keeps its own list of which answer belongs to which question.** Today that comes from Antiphony's
     threads, which don't show a recording kept in someone's account next to a question Antiphony hosts. The five places that
     call `listReplies` for campaigns (ingest, chapters, secrets, private questions twice) would read answers from both.
   - Who may hear an answer stays Bardcast's rule, in `use-cases/prompt-answers.ts`.
   - Update "Your data" and the join page.
2. **Leaving a campaign**, and removing a player, with the rules above. Chapters must skip a player who has left.

The DM's questions stay with Antiphony, under Bardcast. So do chapters, seats and the action log in Bardcast's own
database: those belong to the table, not to a player.

## What this would change

On 2026-11-01 we decided that a player's replies would live in the campaign's space, under the table's own account
(`integration-with-core.md`). Option A keeps the point of that decision, that members own what they write, but not the address.
B, C and D keep both.

If A is agreed, also update "Who keeps what" and "Who should host what" in `integration-with-core.md`, "What's next" in
`spaces-beta-readiness.md`, and the space rules in `CLAUDE.md`.
