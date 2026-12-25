# Table talk: a campaign as a group thread

**Status: proposed 2026-12-25. Nothing here is built.** Playing should feel like a group text where everyone
answers with voice notes. This is what that takes, what it reuses, and what has to be decided first.

## What changes

A campaign's page is a stack of cards today: the question, a secret, the next chapter, the last one. It becomes one
thread, oldest at the top and newest at the bottom, with a hold-to-talk button always under your thumb.

| In the thread | Today |
|---|---|
| The DM's question, as a message from them | a `Prompt` |
| Answers, as voice notes under it, with their words | replies, behind "Hear the answers" |
| **Table talk: anyone says anything, to everyone** | nothing |
| A chapter, as an episode dropped into the thread | a card on the trail |
| "The party made camp", which opens the place | `Place`, above the cards |
| A secret, which only you and the DM see in your thread | its own card |

Notes play one after another, as in any group chat, so catching up is one tap.

## What it reuses

- **Where recordings live.** Table talk is a recording said to the whole party, so it's kept as any party answer is:
  in the player's own account, in the campaign's space, or at Antiphony if that can't be. Antiphony needs every
  recording to answer a prompt, so each campaign gets one standing "At the table" prompt in `campaignSpace`, made the
  first time somebody talks, as secrets have (`use-cases/secrets.ts`). `saveAnswer`, `keptReplies` and deleting all
  work unchanged. It must not be listed as a question anyone still has to answer.
- **Showing up by itself.** Every change in a campaign already has everyone look again (`use-cases/turns.ts`), and
  words arrive the same way.
- **Who may hear.** The same rule as an answer the party hears. Secrets, and questions only the DM hears, never show
  for anyone else, not even as "Wren said something".

## To decide

1. **Does table talk count as the story?** Proposed: no, unless you say so. The button speaks as you, and a switch
   beside it says "as Wren". Only what's said as the character teaches Bardcast about them or can reach a chapter.
   People have to be able to joke without it ending up in an episode.
2. **Alerts.** Proposed: a new kind, off by default, with several notes close together making one alert. A question
   that's waiting on you always alerts separately, so chatter never buries your turn.
3. **Typing.** Proposed: voice first, with typing as the quiet way in, for someone on a train or who can't speak.
4. **Until you've answered, do you see others' answers?** Proposed: yes. It's a conversation, and hearing Bram go
   first is what makes Wren want to answer. The DM can still ask privately.

## Order

1. **The thread.** The campaign's page as one thread of what already exists, notes that play through, and the
   question waiting on you held at the bottom. No new data.
2. **Talking.** The hold-to-talk button, the standing prompt, and the "as Wren" switch.
3. **The DM in the same thread.** They ask by talking, and the one next step (ask, wait, write, listen, share) sits
   at the top. The console keeps the settings.
4. **Into the story.** What's said in character feeds the next chapter, and quick reactions with your seal.

## Watch for

- A thread that's long: load the newest first and page back. Signed links last under an hour, so fetch a note's link
  when it's played.
- Every note is transcribed, which costs something each time. Keep the 90-second limit.
- A player who leaves takes their notes with them, so a thread has to read well with gaps.
