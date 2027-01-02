# Onboarding: hide, or join them

**Status: steps 1 to 4 are built (2027-01-02), but for the stranger at the door. The rest is a plan.** What's under "Agreed" came from talking it through. Everything
marked *proposed* is still to agree.
It builds on [`arrival.md`](arrival.md), which describes what's there today, and replaces the parts listed at the end.

Bardcast is a group chat where you're your character ([`group-chat.md`](group-chat.md)). Arriving was designed for one person making a character by
themselves. This starts from the friend who's been invited, because that's how most people will come.

## Agreed

1. **The first screen asks one thing: hide, or join them.** Joining is for somebody with a code. Hiding is for everyone else.
2. **With a friend's link, it's your friends at the fire.** Joining them means signing in, and then you have a character or you make one.
3. **An invite says which group it is and who sent it,** before you sign in.
4. **Your friends' voices at the fire are real recordings,** made for whoever joins next. Not clones.
5. **Hiding is today's chapter,** and it leads to starting a group: "Who's coming with you?"
6. **Anyone can start a group and talk in it.** Campaigns stay with people who've been invited to host, because episodes and cloned voices cost money.
7. **The questions that make a character also teach the chat.**
8. **Whoever sent the invite is named as themselves,** not as their character.
9. **Everyone in the group is asked for a line for the fire, once.**
10. **The first screen says what this is:** "A group chat where you and your friends stay in character."

## The first screen

> *A campfire burns down the road. Three travelers are resting.*

| | The fire | Lit | Quiet |
|---|---|---|---|
| **No link** | Three strangers | [Hide behind some rocks] | [I know them], [Sign in] |
| **A friend's link** | Your friends' characters | [Join them] | [Been here before? Sign in] |

- **"I know them" asks for the code.** When it's right, the strangers turn out to be your friends, and it carries on as if you'd had the link.
- **One plain sentence says what this is:** "A group chat where you and your friends stay in character." It's on the first screen both ways.
- **A link that's run out** says so, and to ask your friend for another. The fire goes back to strangers.
- **Already signed in?** A link skips to choosing who to bring. Without one you never see this screen: you land in The Lantern.

## Joining them

> *Dana saved you a seat.*
> **Friday people**

1. **The fire.** Your friends' characters, in their own colours, saying the lines they left for you. Words are on the page too.
2. **[Join them]**, then sign in. Somebody without an account makes one here. In plain words: "Your character lives in your own account, so you need one.
   It's free, and it's also a Bluesky account."
3. **You have a character:** choose who to bring, or make someone new.
4. **You don't:** "And who are you?" You make one on the road, with your friends gone on ahead. After the first answer and a name you can stop and go in, as now.
5. **The tavern.** They're at a table. You're in the chat, they've been told you're there, and you say your first line ("Walking in").

**Signing in comes before they've done anything.** For somebody without an account, that's where they're most likely to give up. So the fire
has to do the persuading: seeing friends and hearing them comes first, and nothing else does. When we can see how many leave there, we'll know if it has to
move after the first answer, as it does for someone hiding.

## Hiding

The chapter on the home page, the fog and the voice stay as they are, and so does signing in after the first answer. Only the end is new.

1. They leave, you follow, the fog takes them, you choose and you roll.
2. "Who are you when nobody's watching?" You answer out loud, sign in, and make your character on the road.
3. The tavern. Nobody's at your table: **"It's a long road alone. Who's coming with you?"**
4. You name your group, leave your own line for the fire, and get a link to send. [Not now] goes into The Lantern, where the board offers it again.

So the home page opens on strangers at a fire, and ends with you at one. The first friend you ask finds only you there.

**A group talks on its road while it has no campaign.** That's built ([`play.md`](play.md), "The road"), and so is starting a group from The Lantern.
What's left is asking at the end of this walk. Until then, someone who can't host arrives at The Lantern with their character, as now.

## Lines at the fire

**Built** (`use-cases/fire.ts`, `components/MyLine.tsx`, `components/FireLines.tsx`).

> "Say something for whoever comes down the road next."

- **When we ask:** whoever makes an invite, as they make it. Everyone else once, after a few days in the group (the wait is *proposed*). From then on it's in the group's page,
  to change or take down.
- **Short:** ten seconds. They hear it back before it's kept.
- **We say who'll hear it, before they record:** "Anyone with your group's invite link can hear this, and see Bramble's name and face."
- **Nobody's at the fire unless they've said yes.** That covers the character's name and how they look. Somebody who says yes without leaving a line sits quietly.
- **Never anyone's own name, handle or account,** except whoever sent the invite, who's named as their account shows them.
- **One line for each character in each group.** A new one replaces it.
- **Up to three at the fire:** whoever sent it, then whoever left a line most recently. One line shows at a time, and playing it goes on to the next.
- **It's gone when they leave the group or take it down,** from Antiphony too, and a cancelled invite plays nothing. That's the rule in
  [`campaign-recordings.md`](campaign-recordings.md).

**Where it's kept:** not with anything said in a campaign, and not publicly in anyone's account. It goes in a space of its own for each group, at Antiphony, for
"whoever has an invite". Bardcast checks the code each time and plays the recording itself. It gives out no Antiphony link, which would go on working for a while
after a line is taken down, and could say whose account it was. It teaches nothing about the character, trains no
voice and reaches no episode.

## What a link shows before you sign in

**Built** (`use-cases/fire.ts`, `screens/Friends.tsx`). It shows the group's name, the handle of whoever sent it while they're still in the
group, and up to three characters who've said yes: their names, how they look, and any line they've left. **Not** how many people are in it, the campaign, its DM, or anything that was said.

- **How they look is how they look in their campaign,** which goes by their place in its party. So a code can hint that a party has at least so many people in it, and no more.

- Codes are 16 random characters, so they can't be guessed. Each address can look up 30 a minute (`INVITE_LOOKUPS` in `wrangler.jsonc`).
- Whoever makes an invite is told what the link shows, beside the copy button.
- **Saying yes** is on the group's page, for anyone with a character there, and can be changed. After three days somebody who hasn't said is asked once, on the home page.
- A group can have a name you wouldn't show a stranger. The same note covers that.

## The questions teach the chat

Making a character already is a chat: somebody asks out loud, and you answer out loud. So it should look and work like one, and each question can show one
more thing about it. Nobody reads a tutorial, and every answer still makes the character.

**The questions themselves don't change.** What's asked next is still chosen from what we don't know about the character yet
([`character-creation.md`](character-creation.md)), and no question is added just to teach something. A lesson is in *how* it's asked: which button, what's
above the wax, what's quoted.

**The same screen as the chat.** The same wax in the same place, the same bubbles, you on the right. By the time they walk in, they've been using it for a while.

| When | What they see | What it teaches |
|---|---|---|
| The first question | "Hold the wax while you talk, or tap it." Their words come up in a bubble | How to talk, and that it's out loud |
| Above the wax, every time | "Only you can hear this" | To look there for who hears, because it always says |
| The name | "Talk as yourself" turns into **"Talk as Bramble"**, and the wax takes their colour | From here on you're them. That's the whole idea |
| The next question, which already picks up what they said | Their own words quoted above it | Replying, and that people answer what you said |
| One that puts them somewhere ("You find them asleep by their fire.") | It waits as **"Your turn"** | What a DM's question looks like, and that it waits for you |
| "Sounds like a paladin, or maybe a ranger. Which is it?" | They choose | You have the last word on who you are |
| The stranger at the door | The label changes to **"Only your DM"** | Some things only the DM hears |

- **Every label is true.** Nobody in the party hears what's said while making a character, so it never says "Everyone". If there's no DM yet, the stranger says "Save
  it. Someone will ask," and nothing is recorded.
- **One new thing at a time,** in a few words where they're already looking. No arrows, no pop-ups, nothing to dismiss.
- **Friends can go in after two questions,** so they've had the first three. The rest come the first time each is useful in the chat: "Your turn" when
  the DM asks something, "Only your DM" when they first choose it.
- **Some things only make sense with people there,** so they wait for the chat: playing everything you missed, seals on what somebody said, and "That was me" for
  when you weren't in character.
- **Once each.** Lessons are a list, like places and moments, and Bardcast keeps which ones somebody has had. Making a second character teaches nothing.

**How it's built** (`screens/CreationChat.tsx`, `packages/domain/src/lessons.ts`):

- **Three things are lessons:** talking as your character, replying, and "Your turn". The rest of the table is just how the screen always looks. Each is one line
  above the wax, gone once they've said something with it there.
- **The first three follow-ups show one each,** in that order, whatever they ask about. From the third on they're asked as "Your turn".
- **In the chat** a lesson shows when it's useful: the first two as they talk to everyone, the third when a question from the DM is up.
- **Bardcast keeps which ones somebody has had** (`lessons`), so they don't come back on another device or with a second character.
- **Somebody hiding gives their first answer in the fog, before signing in,** and that screen still looks as it did. The chat starts with their answer in it.
- **Cloning their voice isn't asked about here.** That waits until there's an episode to make ([`character-creation.md`](character-creation.md)).
- **Not built: the stranger.** In the chat, "Only your DM" already says who hears it.

## Walking in

**Built** (`takeSeat` tells the others, `use-cases/chat.ts` puts it in the chat, `screens/CampaignProgress.tsx`).

They're not done when the character is finished. They're done when they've said something and somebody has answered.

- **The chat says it:** "Bramble Thorne came in out of the rain." The others get an alert, once: "Bramble Thorne just walked in". It's under "When a campaign
  starts, ends or is deleted, or someone joins or leaves". Coming back after leaving isn't news. When they came in is when they took their seat, so it isn't kept anywhere else.
- **One easy line to answer,** from the story, held above the wax: "They've all turned to look at you. Say something." With one other there, it's them who's turned. It's in character, like anything
  else on the path. If a question from the DM is already waiting, that comes first instead. It goes once
  they've said or answered anything, and no lesson shows while it's there. Where the party has stopped somewhere, there's only what there is to do there.
- **They can listen first.** What was said before they came plays through from "Listen to them first", and nothing hurries them.
- **Alerts are offered after their first line,** not before. That's when there's something to hear back. The Lantern doesn't offer them sooner either.
- **With nothing running, they walk onto the group's road** ([`play.md`](play.md)), and it goes the same way.

## What it replaces

| In `arrival.md` today | Now |
|---|---|
| "Followed a link": a page that can't say who it's from, then [I'm new here] and the mist | The fire, with your friends at it. The mist is only for hiding |
| "They're waiting for you", from the voice | Their own voices |
| Sign in after the first answer, for everyone | Still, when hiding. First, when joining |
| The tavern with no campaign: a box for a code | "Who's coming with you?" |
| Beats 6 and 7, the stranger and the Keeper's book | The stranger stays, as the lesson on "Only your DM". The Keeper's book is unchanged, and still later |

"Host a campaign" in the menu becomes "Start a group". Somebody who may host is asked about a campaign after that.

## In this order

Each step ships by itself.

1. **Built, but for the stranger: making a character looks and works like the chat,** with the lessons, and the chat teaches whatever they skipped. Needs nothing else, and helps everyone who
   arrives.
2. **Built: the fire with your friends at it.** The two buttons, the sentence saying what this is, what a link shows, and saying yes to being there. Everyone
   sits quietly.
3. **Built: lines at the fire.** Recording one, playing it, taking it down.
4. **Built: walking in.** The chat says they came in, the others are told, and there's one line to answer.
5. **"Who's coming with you?"** Next. The road it needed is built ([`play.md`](play.md)), and it doesn't have to wait for The Lantern.

## How we'll know it works

- **Nothing shows that shouldn't:** tests that a code gives only what's listed here, that somebody who hasn't said yes is never there, and that leaving takes
  them and their line away.
- **With test users, in a browser:** Dana makes a link, Noor opens it signed out, sees Dana's character, signs in, makes a character and says a first line. Dana
  sees it.
- **Counted, without keeping what anyone said:** how many who open a link join, how many make a character, and how many say something in the chat.
- **Done when** a friend who's never heard of Bardcast goes from the link to being answered in the chat without asking anybody what to do.
