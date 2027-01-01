# A chat of its own, with campaigns under it

**Status: steps 1 to 4 are built (`use-cases/chats.ts`, `campaign.ts`, `invites.ts`, `people.ts`). Step 5, a DM leaving, is a plan.** It's the first piece of
[`group-chat.md`](group-chat.md). What's marked *proposed* is still to agree. On screen a chat is called **a group**, because a campaign's own page is already a chat.

A campaign used to be the people, the story and the recordings at once. This gives the people a record of their own, the chat, so a group can
play one campaign after another. Bardcast keeps that record until a chat can be a real atproto group.

## Decided

1. **A chat has admins and members, and campaigns are under it.** Everyone in a campaign is in its chat. Not everyone in the chat has to be in
   every campaign.
2. **Anyone in the chat can start a campaign in it,** and is its DM. See "Who pays" below.
3. **If a DM leaves, their campaign pauses** until somebody takes it over. What was only for the old DM doesn't pass to the new one.
4. **A chat's only admin chooses another before they can leave.**
5. **No recording moves, and nobody hears anything they couldn't before.** A chat holds no recordings, so it has no space yet.

## What's kept where

| | Stays on the campaign | Goes to the chat |
|---|---|---|
| People | Its DM, its party and their seats | Who's in the chat, who's an admin, and the character each came as |
| Words | Title, premise, rules, readiness | The chat's name |
| Ways in | | Invites |
| atproto | Its space, private spaces | `groupDid` |

- **`chats`**: an id, a name, who started it and when, and `groupDid` once there is one (not added yet).
- **`chat_members`**: a row for each person, with whether they're an admin, and their character. Rows rather than a list inside the chat, so two people
  joining at once can't undo each other.
- **`chat_invites`**: a code, its chat, and who made it.
- **`chat_campaigns`**: which chat each campaign is in. Apart from the campaign, so converting one never rewrites it, and can't undo
  somebody joining at that moment.
- **On the campaign**: `removed` and `endedAt`, and later `dmLeftAt`, explained below. These are app state, as `space` is, and not
  part of the published record.
- **No lexicon for a chat.** Its record is the group's own (`org.atgrp.*`), when there is one.

`campaignRole` stays the only thing that says who may see and do what in a campaign. Being in the chat, or its admin, never adds to it. A second
function, `chatRole`, answers for the chat.

## Today's campaigns

- **Each becomes a chat with one campaign in it.** The chat takes the campaign's title, its DM becomes the admin, and its party the members, each with
  the character in their seat.
- **The chat's id comes from the campaign's** (`campaign.1a2b` is in `chat.1a2b`), and it's only made if it isn't there. So converting can
  run twice, stop partway, or happen at the same moment as somebody joining, and end up the same.
- **The 15-minute job converts them,** and anything that needs a campaign's chat converts it on the spot if the job hasn't got there.
- **Deleted campaigns too,** so one that's brought back has a chat. Until then the chat is there without it.
- **While the chat and a campaign of yours in it have the same name,** the name is shown once.
- **Every `/campaigns/…` link stays as it is.** Starting a campaign without saying which chat gives it a new one.

## Inviting and joining

- **An invite is to the chat,** and any admin can make one. It lasts 14 days.
- **You join as a character,** as today.
- **If one campaign is running you join that too,** so for most people nothing changes. With none, or several, you're in the chat and choose.
- **Anyone in the chat can join a campaign in it,** unless its DM has taken them out. The campaign remembers who was
  `removed`, and only its DM can let them back.
- **From outside a campaign you see its title, its DM and who's playing.** Nothing that was said, and no episodes.

## Who pays

Writing and voicing episodes costs Bardcast money, so starting a chat needs an invitation to host (`mayHost`). Agreed 2027-01-01:

- **Hosting passes to the chat.** In one started by somebody who may host, anyone may start a campaign and make its episodes, with up to
  three running at once (`MAX_RUNNING`).
- **So one invitation can cost up to three campaigns' worth,** run by people you didn't choose.
- **It's looked up each time.** If whoever started the chat may no longer host, nobody there can start a campaign or make an episode, unless they may
  host themselves.
- **A campaign that's ended or deleted makes room for another.** One can't be opened again while three are running, and one that's brought back
  after being deleted comes back ended.
- Only people who run a campaign are asked for the permission to make spaces in their account, when they sign in. So somebody's first campaign
  has its recordings at Antiphony until they sign in again, and the page they see when they've made it says so.

## Ending a campaign

- **Its DM ends it,** and can open it again. `endedAt` says when. The party is told.
- **Everyone in it can still listen and read.** Nothing new can be said, asked or made. Nothing is deleted.
- **People can still leave it,** and its DM can still take somebody out or delete it.

## Leaving

- **Leaving a campaign** is as now ([`campaign-recordings.md`](campaign-recordings.md)), and you stay in the chat.
- **Leaving the chat** leaves every campaign in it. It says first what goes from all of them, in one place, with one choice about your own account.
- **An admin can take somebody out of the chat,** which does the same, cancels the chat's invites and tells them. Any campaign they were the DM of ends. Somebody who's
  only a DM can take them out of their campaign, and no further.
- **If you're the DM of one that's running,** you end it or delete it first (until step 5).
- **What you ended or ran stays yours to hear** after you've left the chat, but can't be opened again.
- **The only admin is asked to choose another.** The last person in it can just leave, and the chat goes too, once its campaigns have.
- **A chat can only be deleted with no campaigns left in it,** counting deleted ones that can still be brought back.

### When a DM leaves

Today a DM can't leave. This is the hardest part, because **a campaign's space is in its DM's account, can't change owner, and always lets its owner
in.** So whoever was DM can go on listening to what's already there, and would hear anything new that was added.

- **From the moment they leave, nothing more is saved in their spaces.** That's what pausing is for. The party can read and listen, as when a
  campaign has ended. `dmLeftAt` marks it, and `campaignRole` stops counting them.
- **They're told this before they go, and so is the party after:** "Dana can still hear what was said up to today."
- **Anyone in the party may take it over** (*proposed*: the first to offer, if an admin says yes). Someone who takes over while playing keeps their
  character.
- **The new DM's account gets a new space,** and new private ones as they're needed. What was said before stays where it is and still plays for the party,
  because Bardcast can read it. So a campaign has to keep a list of its spaces, and not just one. `whoMayUse`, Bouncer's policies, `checkSpaceAccess` and deleting
  for good all look only at the current DM's today.
- **The old DM's questions stay** unless they have them deleted from their account, as when deleting a campaign. Episodes stay.
- **Secrets, and answers only the old DM heard,** aren't shown to the new DM. Each player still sees their own. They can't be used in an episode any more.
- **Handing over while staying is the same thing,** and the old DM can stay on as a player. They keep what they already knew.

## In this order

Each step ships by itself.

1. **Built: the chat's record.** The tables in all three stores, converting, and every new campaign getting a chat. `GET /api/chats` lists yours, each
   with its campaigns.
2. **Built: invites** are to the chat, and `chatRole` says who can make one. Codes from before don't work any more: nobody was
   using Bardcast yet.
3. **Built: a second campaign.** Starting one in a chat, joining it, ending one, and who pays. Each chat has a page (`/groups/…`), and a campaign's
   title opens the way to it and to your others there.
4. **Built: leaving the chat,** taking somebody out of it, choosing another admin, renaming it, and deleting an empty one.
5. **A DM leaving and handing over.** Until it's built, a DM can't leave a chat while they run a campaign in it: they end or delete it first.

The road between campaigns is later: it needs a space of its own ([`play.md`](play.md), "A trail with no campaign"). Until then a chat with nothing running
shows its past campaigns and a way to start one.

## How we'll know it works

- **Converting:** run twice, run alongside somebody joining, and run on a deleted campaign that's then brought back. Each ends with one chat and the right people.
- **Nobody gains anything:** for everyone in a chat who isn't in a campaign, its admin included, every campaign address answers as it does to a
  stranger, apart from its title, DM and party.
- **Somebody taken out of a campaign** can't get back in from the chat, or with an old code.
- **After a DM leaves,** nothing is saved in their spaces, and no secret reaches the new DM.
- **With test users, in a browser:** two campaigns in one chat, run by different people.

## To agree

**Who can hand a campaign to a new DM?** *Proposed:* an admin says yes to whoever offers.
