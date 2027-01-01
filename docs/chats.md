# A chat of its own, with campaigns under it

**Status: steps 1 and 2, the chat's record and its invites, are built (`use-cases/chats.ts`, `invites.ts`). The rest is a plan.** It's the first piece of [`group-chat.md`](group-chat.md). What's marked *proposed* is still to
agree.

Today a campaign is the people, the story and the recordings at once. This gives the people a record of their own, the chat, so a group can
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

- **`chats`**: an id, a name and when it was made, and `groupDid` once there is one (not added yet).
- **`chat_members`**: a row for each person, with whether they're an admin, and their character. Rows rather than a list inside the chat, so two people
  joining at once can't undo each other.
- **`chat_invites`**: a code, its chat, and who made it.
- **`chat_campaigns`**: which chat each campaign is in. Apart from the campaign, so converting one never rewrites it, and can't undo
  somebody joining at that moment.
- **On the campaign**: `removed`, `endedAt` and `dmLeftAt`, explained below. These are app state, as `space` is, and not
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
- **Deleted campaigns too,** so one that's brought back has a chat. Until then, nobody sees a chat with nothing else in it.
- **Nothing on a screen changes.** While the chat and its only campaign have the same name, it's shown once.
- **Installed apps keep working.** `/api/campaigns` and every `/campaigns/…` link stay as they are. An old app that makes a campaign gets a chat with it.

## Inviting and joining

- **An invite is to the chat,** and any admin can make one. It lasts 14 days, as now. Codes already sent keep working, and let people into the chat and
  that campaign.
- **You join as a character,** as today.
- **If one campaign is running you join that too,** so for most people nothing changes. With none, or several, you're in the chat and choose.
- **Anyone in the chat can join a campaign in it,** unless its DM has taken them out (*proposed*). Today that works by cancelling the invites. Once a
  campaign is open to the chat that isn't enough, so the campaign remembers who was `removed`, and only its DM can let them back.
- **From outside a campaign you see its title, its DM and who's playing.** Nothing that was said, and no episodes (*proposed*).

## Who pays

Writing and voicing episodes costs Bardcast money, so today only people who've been invited to host can start a campaign or make a chapter
(`mayHost`). If anyone in a chat can start one, that has to change:

- *Proposed:* **hosting passes to the chat.** In a chat started by somebody who may host, anyone may start a campaign and make its episodes, up to
  three running in a chat at once. Starting a chat still needs an invitation to host.
- This means one invitation can cost up to three campaigns' worth, run by people you didn't choose. The other way is that only hosts can start one,
  and everyone else is told who in the chat can.
- Either way, they're asked for the permission to make spaces in their account when they start their first campaign, not before.

## Ending a campaign

There's no such thing today: a campaign runs until it's deleted. A chat needs it, to have a next one.

- **Its DM ends it,** and can open it again. `endedAt` says when.
- **Everyone in it can still listen and read.** Nothing new can be said, asked or made. Nothing is deleted.

## Leaving

- **Leaving a campaign** is as now ([`campaign-recordings.md`](campaign-recordings.md)), and you stay in the chat.
- **Leaving the chat** leaves every campaign in it. It says first what goes from all of them, in one place, with one choice about your own account.
- **An admin can take somebody out of the chat,** which does the same, and cancels the chat's invites. A DM can only take them out of their campaign.
- **The only admin is asked to choose another.** If they're the last person in it, they delete the chat instead.
- **A chat can only be deleted with no campaigns left in it,** counting deleted ones that can still be brought back (*proposed*).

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

Each step ships by itself. Until step 3, nobody sees a difference.

1. **Built: the chat's record.** The tables in all three stores, converting, and every new campaign getting a chat. `GET /api/chats` lists yours, each
   with its campaigns. Until step 3 a chat has just the one: joining or leaving the campaign joins or leaves the chat, and deleting it
   for good deletes the chat.
2. **Built: invites** are to the chat, and `chatRole` says who can make one. Codes sent before still work until they run out, and then
   `campaign_invites` can go. Until step 3 an invite also joins the chat's one campaign, and a DM taking somebody out cancels them all.
3. **A second campaign.** Starting one in a chat, joining it, ending one, and who pays. It needs a small switcher under the campaign's title, and
   the Lantern can come before or after. Until now a chat and its campaign have been the same people, and four things rely on it:
   - Leaving a campaign leaves the chat (`leaveChatOf`). It should keep you in it.
   - Deleting a campaign for good deletes a chat with no other (`forgetCampaign`). It should leave it.
   - An invite joins the one campaign (`openInvite`). There may be none, or several to choose from.
   - Taking somebody out cancels the chat's invites. It needs `removed` instead.

   So step 4 has to come with it or straight after: otherwise nobody could get out.
4. **Leaving the chat,** taking somebody out of it, choosing another admin, and deleting an empty one.
5. **A DM leaving and handing over.** Until it's built, a DM can't leave a chat while they run a campaign in it: they end or delete it first.

The road between campaigns is later: it needs a space of its own ([`play.md`](play.md), "A trail with no campaign"). Until then a chat with nothing running
shows its past campaigns and a way to start one.

## How we'll know it works

- **Converting:** run twice, run alongside somebody joining, and run on a deleted campaign that's then brought back. Each ends with one chat and the right people.
- **Nobody gains anything:** for everyone in a chat who isn't in a campaign, its admin included, every campaign address answers as it does to a
  stranger, apart from its title, DM and party.
- **Somebody taken out of a campaign** can't get back in from the chat, or with an old code.
- **After a DM leaves,** nothing is saved in their spaces, and no secret reaches the new DM.
- **An installed app from before this** can still list, open, join and make campaigns.
- **With test users, in a browser:** two campaigns in one chat, run by different people.

## To agree

1. **Who pays:** does hosting pass to the chat, up to three campaigns, or can only hosts start one?
2. **Who can hand a campaign to a new DM?** *Proposed:* an admin says yes to whoever offers.
3. The smaller ones marked *proposed* above.
