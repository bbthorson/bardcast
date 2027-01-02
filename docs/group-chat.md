# A group chat where you're your character

**Status: a proposal (2027-01-01). Only chats of their own, with campaigns under them, are built ([`chats.md`](chats.md)).** What's under "Agreed" came from talking it through; everything marked
*proposed* is still to agree. The chat itself is in [`table-talk.md`](table-talk.md) and what you play in it is in [`play.md`](play.md).

![A sketch of The Lantern, a chat and your room](group-chat-sketch.png)

## The idea

Bardcast is first a group chat, and the reason to join one is to play a character. People already have somewhere to talk as
themselves, so this doesn't try to replace it. Quests, games and episodes happen inside the chat.

## Agreed

1. **You join a chat as a character.** Talking in character is what you do there, not a mode.
2. **The Lantern is how you get to everything else.** It's a tavern. The board has your chats; your room has your settings.
3. **Your friends aren't standing in the tavern.** They belong in a view of their own.
4. **Chats are between friends, by invitation.** Open ones might come later.
5. **A finished campaign is kept,** so people can go back and listen. It's in its chat, which stays on the board.
6. **Enough reactions earn you inspiration.** For now you spend it on a moment for your character in the next episode.
7. **A chat has an admin, and each campaign in it has a DM.** Often the same person. See "Admin and DM" below.
8. **A chat is an atproto group, and a campaign is a space in it.** One chat can have many campaigns. See below.
9. **A player can talk privately with their campaign's DM,** in character and in the same chat. Players can't with each other. See "Only the
   DM" below.

## A chat is a group, a campaign is a space

| | On atproto | What belongs to it |
|---|---|---|
| **Chat** | An Atmosphere Group (`org.atgrp.*`), with a DID of its own | Its name, who's in it, who's an admin, the invites |
| **Campaign** | A space the group owns | What's said in it, the DM's questions, its episodes |
| **Character** | Its player's own account, as now | Their sheet, voice and history |

So a notice on the board is a group, and "finished" is about a campaign. A chat stays where it is on the board when one ends. Today a
campaign is all of this at once, and a group is an optional extra (`campaign.groupDid`, `integration-with-core.md`). This would make
the group the normal case, and take the recordings' space out of one person's account.

**What it needs:**

- **Somewhere to talk between campaigns** (*proposed*): one more space, for the road. That's the trail with no campaign in
  [`play.md`](play.md), so the two become one thing. It lasts as long as the chat does.
- **What's between one player and the DM stays in the DM's account**, in a private space, as now. In a space the group owns, a
  chat's admin could read it: see below.
- **Someone can be in the chat and not in a campaign** (*proposed*), so a campaign keeps its own list of who's playing.
- **A group host**, which is a server of its own. See below.

### The group host

Bluesky has published one, [`group-host`](https://github.com/bluesky-social/group-host) (beta). Its docs, and the code that decides who gets into a
space, were read at 0.16.0 on 2027-01-01. Nothing was run.

**What it gives us:**

- **Bardcast can start a group without sending anyone to another page** (`provisionGroup`). Whoever starts the chat is its first admin. Only
  apps the host's operator names can do this, and it's this host's own method, not the group spec's.
- **Spaces that ask an app who may come in** (`com.atproto.managedspace.policy`). That's how a campaign's space works today, with Bouncer
  answering, so who may hear what in a campaign's space could carry over.
- **Roles, invites, joining by approval and removing people.** Removing someone shuts them out of the group's spaces.
- **A group can move to another host and keep its DID,** so where we start isn't final.

**What to watch:**

- **An admin can read every space the group owns.** They can sign in to any app as the group, and the host always lets the group into its own
  spaces without asking Bouncer. New groups' admins hold that permission. So nothing an admin mayn't hear goes in the group's
  spaces, and an admin who isn't in a campaign could still listen to it.
- **It has to run somewhere that isn't Cloudflare Workers:** one machine, always on, with a disk, a domain and a name under it for each group.
- **It holds each group's keys, which can't be replaced.** Losing them loses the groups, unless an admin has added a recovery key of their own. Scheduled
  backups aren't included.
- **Somebody has to run it.** Searching on 2027-01-01 found no public one that takes other apps' groups. Asking the people behind one is
  cheaper than running ours.

**Until there's one we trust** (*proposed*): Bardcast keeps the chat itself, as its own record with campaigns under it, and adds the
group's DID when there is one. Screens are built on that record and don't change when the group arrives. Campaigns go on using a space in the
DM's account. A space can't change owner, so those started before stay there and only new ones go under the group.

**Try it first:** run the host on a test domain, start a group from the test copy of Bardcast, open a campaign's space in it with Bouncer deciding, and
save and play a recording from two real accounts.

How people arrive is in [`onboarding.md`](onboarding.md).

## The Lantern

- **The board is the biggest thing in it, and readable as you arrive.** Each chat is a notice: its name, the newest thing in it, and
  the seals of who's there. Whatever needs you most is at the top and has the candle. Tapping one goes straight in.
- **The blank notice** starts a chat or uses an invite. An invite you've been sent could already be pinned there, with your name on it
  (*proposed*).
- **With more chats than fit,** tapping the board opens all of them as a list (*proposed*).
- **A chat with nothing running is paler and lower down** (*proposed*). Its finished campaigns are inside it. The sketch shows a
  finished one pinned by itself, from before rule 8.
- **Alerts skip the Lantern** and open the chat (most do now).

**Your room** has your characters, voice, seal, alerts, account and data. The picture is only the way in: every row opens an ordinary
page.

**What this replaces** (*proposed*): the two side menus, the campaigns page, and the cards under the room today. What those cards say
becomes the line on each notice. The characters at the bar move to your room.

## In a chat

- **One campaign on screen at a time** (agreed 2027-01-01). A chat can have more than one running, and each has its own stream, so it's always clear which
  story something belongs to. The campaign's name is under the chat's title, and tapping it switches to another. With only one
  there's nothing to switch, and it doesn't look like there is.
- **With none running, it's the road:** the characters, talking between campaigns.
- **A notice on the Lantern's board opens whichever campaign needs you,** or else the one you were last in (*proposed*). In the switcher, a
  campaign with something new is marked (*proposed*).
- **One way back,** always top left: the Lantern.
- **The title opens the chat's own page** (*proposed*): who's in it as their characters, each opening their sheet; past episodes; and
  leaving. This is the view your friends belong in.
- **For an admin that page has the chat's settings too** (*proposed*): its name, invites, taking somebody out. A campaign's own settings,
  and deleting it, are its DM's ("Running a campaign" below).
- **An aside is you, not your character.** "Back in ten, feeding the cat." It's one tap from the wax, looks quieter, earns nothing and
  reaches no episode, as now. "That was me" still moves something there.

## Admin and DM

Agreed 2027-01-01. Friends can take turns running a game without starting a new chat.

| | Looks after | Can |
|---|---|---|
| **Admin** | The chat | Change its name, invite people, take somebody out of it |
| **DM** | One campaign | Ask questions, open places, make episodes, hear what's only for the DM |

- **Whoever starts a chat is its admin, and whoever starts a campaign is its DM.** When that's one person, the app needn't mention the
  difference.
- **Being admin gives no say in a campaign,** and Bardcast shows an admin no more of one than any other player. Once a chat is a real group, an admin could still
  listen to its campaigns by another app ("The group host" above). What's only for the DM is safe from that.

## Running a campaign

Agreed 2027-01-01: the DM runs it from the chat, and the separate console goes. They should feel like somebody at the table, and be able to do all of it
on a phone.

- **One button beside the wax, which only the DM sees,** opens three choices: ask something, open a place, make the episode. Each shows in the chat
  as it happens.
- **The next step is one line at the top:** "Waiting on Bram and Lark", "Ready for an episode". Tapping it does that.
- **What isn't shared yet, only the DM sees:** a finished episode until they've heard it, and a place's moments until they've approved them.
- **The same wax as everyone.** They speak as the DM, or as their own character if they're playing too. The label above it says which.
- **Settings are on the campaign's page,** with deleting it.

Where everything in the console goes (the places are *proposed*):

| In the console today | Where it goes |
|---|---|
| Ask the party, and Bardcast's suggestions | "Ask something" |
| The place, its moments and their drafts | "Open a place" |
| Write the next chapter, with a note for it | "Make the episode" |
| Checking for answers | Nowhere. They arrive by themselves |
| Hearing answers, and what was told only to the DM | In the chat, marked |
| How well Bardcast knows each character | The line at the top in short, and each character on the campaign's page |
| How well to know them first | The campaign's page |
| A chapter's script: changing lines, who says them and how | **A page of its own,** opened from the unshared episode. It's the one thing that needs room |
| Past chapters | The campaign's page |
| Taking a player out | The campaign's page, for that campaign. Out of the whole chat is the admin's |
| Invite link | The chat's page, as the admin's |

## Only the DM

Agreed 2027-01-01. Telling the DM a secret and answering only to them are built. Talking back and forth is planned in [`play.md`](play.md).

- **It's in your stream, not a thread of its own.** You choose "Only the DM" above the wax. It's clearly marked, and only you two see it.
- **It's your character talking.** For moving Tuesday's game, people have other apps.
- **The others aren't told,** not even that somebody is whispering. The DM can ask to bring
  it into the open, and it takes a yes from whoever said it. Until then it reaches no episode ([`play.md`](play.md)).
- **Using one in an episode asks the player first.** The DM taps "Use this in the episode", and the player gets one question: "Can the
  others find out?" If they haven't answered by the time the episode is made, it's left out. Today the DM can add a secret to the
  chapter's note without asking, so that button changes. A DM can still write what they like in the note: this is a courtesy the app
  keeps, not a lock.
- **It earns no inspiration,** because nobody else can react to it.
- **It doesn't always get an answer,** and says so: "Your DM has heard this." Otherwise a DM with five players owes five conversations.
- **It goes to that campaign's DM, not the chat's admins,** and is kept in the DM's own account, where admins can't read it.

## Inspiration

Everybody is in character, so it isn't for that. It's for the line that made the table laugh, or the choice that cost something.

- **A reaction is your seal, pressed onto what somebody said.** One each per message. Everyone sees whose.
- **Only what's said in character can earn,** and your own seal on your own words doesn't count.
- **Five reactions, across anything you've said, make you inspired** (*proposed*). In a small chat five on one message may be
  impossible, so they add up. The chat says "Bram is inspired". Only you see how far along you are.
- **You hold one at a time. Earn another and you give it to someone** (*proposed*), which is the D&D rule.
- **The DM can give it outright** (*proposed*).
- **Spending it:** you say what you want for your character, and the DM sees it when they make the next episode. They decide how it
  happens. Once there are dice it can also be a reroll, which is the D&D rule.
- **Reactions teach Bardcast nothing** about a character, and nobody's phone rings for one. Becoming inspired does alert you (*proposed*).
- If a message is deleted, moved to an aside, or its speaker leaves, its reactions go. Inspiration already earned stays.

## Still to agree

1. **Can somebody type a line in character?** *Proposed:* later, and their character says it in their cloned voice. It costs money each time, so
   they'd choose it knowingly, and it would be marked as typed.
2. **Is five the right number?** It's a guess. Try it with a real group.
3. **A chat with no DM** is a trail ([`play.md`](play.md)). *Proposed:* after the rest, and with nothing to spend inspiration on until there are dice.
4. **Does inspiration belong to the chat or the campaign?** *Proposed:* the campaign, since its DM is who you spend it with.

## In this order

The first only makes room for the rest. After it, each is useful alone. Real groups come in once the trial above works and there's a host.

1. **A chat of its own,** kept by Bardcast, with campaigns under it. Built, except for a DM leaving: see
   [`chats.md`](chats.md), with who can start a campaign and what happens when a DM or the only admin leaves.
2. **The Lantern and your room.** Mostly moving what exists. First, colours and parts are named by purpose, so the new screens are ready for
   the chat to look like where the party is ([`lands.md`](lands.md), step 1).
3. **The chat's own page,** and the DM's tools moving into the chat. The biggest piece. The console goes last, once nothing is only there.
4. **Reactions,** then inspiration and spending it on a moment.
5. Rolling, and everything after it in [`play.md`](play.md).

**Done when** a real group comes back to a chat on their own, several days running, without the DM asking them anything.
