# Table talk: a campaign as a group chat

**Status: the chat and replying are built (steps 1 and 2 below). The DM's side, initiative and the way into the
story aren't.** Playing should feel like a group text where everyone answers with voice notes. The rules below were
agreed on 2026-12-25. Where the party is, rolling, and talking alone with the DM are planned in
[`play.md`](play.md).

## One stream (2026-12-31)

**This replaces rules 2 to 4 and "Threads" below, on the screen.** The major thing Bardcast has to get right is friends
hanging out, dropping in and out through the day; an episode is what they keep from it. Threads worked against that: a
reply went in under an old post, where nobody saw it.

- **Everything is in the order it was said, newest at the bottom.** A reply quotes what it answers, unless that's right
  above it. Tap somebody's words to reply to them.
- **The wax never moves.** Who it's going to is chosen above it: everyone, one of the party, or only the DM. The wax says
  who's talking. On the path it starts on everyone, and a question waits as "Your turn".
- **What people say as themselves is in the same stream**, dashed and marked "not in character", and still out of the story.
- **Messages are glass** (`glass` in `packages/brand/theme.css`), so the woods show through. Paper is for what you hold.
- **What's kept hasn't changed**: a reply is still `under` a post. `GET …/chat?stream=1` puts it all in one line, and says
  what to reply under (`thread`), what it answers (`answering`) and who's out of character (`aside`). Without `stream` it's the
  old shape, for an app installed before this.

## The rules

1. **Main posts are your character, and count. Replies are you, and don't.** Taking your turn puts a main post in the
   chat. Anything said under a post is people talking: Bardcast learns nothing from it and it never reaches a chapter,
   so nobody has to flip a switch before joking. (The path is the exception: there the characters answer each other, and it
   counts, [`play.md`](play.md). The button says "as Wren" when it does.)
2. **The button always works.** On your turn it says "Take your turn as Wren". Otherwise it says "Reply to Bram" and
   answers the newest post, with nothing to open first. It always says what it's answering, and who will hear.
3. **The latest two replies show under each post** and play there. Only a longer thread has to be opened, and it opens
   in place.
4. **"At the table" is always open**, for what isn't a reply to anything ("running late tonight").
5. **Hear others first if you like.** A question can still be asked privately.
6. **Alerts:** a question that's waiting on you, always as its own kind. A reply, only to whoever was replied to.
   Nobody's phone rings for other people's chatter, except the first thing said after three quiet hours (2026-12-31,
   `wakeQuietChat` in `use-cases/talk.ts`): "Wren is talking", once, to everyone else, and never what was said. In a
   chat people drop in and out of, nobody would know to come back. It has its own switch.

## What changes

A campaign's page was a stack of cards: the question, a secret, the next chapter, the last one. It's one chat now,
oldest at the top and newest at the bottom, with a hold-to-talk button always under your thumb.

| In the chat | Before |
|---|---|
| The DM's question, as a message from them | a `Prompt` |
| Answers, as voice notes under it, with their words | replies, behind "Hear the answers" |
| **Table talk: anyone says anything, to everyone** | nothing |
| A chapter, as an episode dropped into the chat | a card on the trail |
| "The party made camp", which opens the place | `Place`, above the cards |
| A secret, which only you and the DM see in yours | its own card |

Notes play one after another, as in any group chat, so catching up is one tap.

## Threads

- **One level deep.** A reply to a reply joins the same thread and says whose it follows ("to Bram"). Voice can't be
  skimmed, so branches inside branches would lose people.
- **Only under what the whole party can see.** A question only the DM hears, its answers, and secrets can't be replied
  to, so nothing said to everyone can hang off something they weren't told.

## What it reuses

- **Where recordings live.** A reply is said to the whole party, so it's kept as any party answer is: in the player's
  own account, in the campaign's space, or at Antiphony if that can't be. Antiphony needs every recording to answer a
  prompt, so each campaign has one standing "At the table" prompt, made the first time somebody talks, as secrets have.
  Every reply answers that one, whichever post it's under. It's never listed as a question.
- **What it's under.** Bardcast keeps that beside the recording's uri (`table_talk`, `use-cases/chat.ts`). The
  recording's own record names only the standing prompt. Having it name the note it follows would let another app show
  the same threads, but whether Antiphony takes a parent in another player's account hasn't been checked.
- **Not an answer.** Because a reply answers the standing prompt and never the question, nothing that reads answers can
  mistake a joke for somebody's turn.
- **Showing up by itself.** Every change in a campaign already has everyone look again (`use-cases/turns.ts`), and
  words arrive the same way.
- **Who may hear.** The same rule as an answer the party hears. Secrets, and questions only the DM hears, never show
  for anyone else, not even as "Wren said something".

## Initiative

A mode the DM calls for a fight or a tense scene, not how the campaign always runs. The rest of the time anyone the DM
has asked can take their turn when they like.

- Bardcast rolls it from the character sheets and shows the order in the chat.
- Only whoever's up can make a main post. Everyone can still reply to anything, so waiting is when the banter happens.
- **A turn can't get stuck.** After a time the DM picks, it passes on. That person can still act later in the round, and
  the DM can skip someone.

## Into the story

A reply can be marked as part of the story, by a player or the DM, and only counts once whoever said it agrees.

## Order

1. **Built: the chat.** The campaign's page is one chat of what was already there, notes play through, and the question
   waiting on you is held at the bottom.
2. **Built: replying**, under any post the party can see, and at the table.
3. **The DM in the same chat.** They ask by talking, and the one next step (ask, wait, write, listen, share) sits at the
   top. The console keeps the settings.
4. **Initiative.**
5. **Into the story**, and quick reactions with your seal.

Still open: typing, as the quiet way in for someone on a train or who can't speak. Campaigns only take recordings today.

## Watch for

- A chat that's long: the newest six questions and everything since load first, and "Earlier" goes back. Signed links
  last under an hour, so a note that won't play gets a new one and tries again.
- Each recording on the page is one lookup at Antiphony. If a page gets slow, that's where to look.
- Every note is transcribed, which costs something each time. Keep the 90-second limit.
- A player who leaves takes their notes with them, so a chat has to read well with gaps.
