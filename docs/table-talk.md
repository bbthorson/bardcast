# Table talk: a campaign as a group chat

**Status: proposed 2026-12-25. Nothing here is built.** Playing should feel like a group text where everyone
answers with voice notes. This is what that takes, what it reuses, and what has to be decided first.

## What changes

A campaign's page is a stack of cards today: the question, a secret, the next chapter, the last one. It becomes one
chat, oldest at the top and newest at the bottom, with a hold-to-talk button always under your thumb.

| In the chat | Today |
|---|---|
| The DM's question, as a message from them | a `Prompt` |
| Answers, as voice notes under it, with their words | replies, behind "Hear the answers" |
| **Table talk: anyone says anything, to everyone** | nothing |
| A chapter, as an episode dropped into the chat | a card on the trail |
| "The party made camp", which opens the place | `Place`, above the cards |
| A secret, which only you and the DM see in yours | its own card |

Notes play one after another, as in any group chat, so catching up is one tap.

## Threads

Any message can be replied to, and its replies stay together under it.

- **A question is a thread already.** Its answers are its replies, and so is the banter about them: Bram can react to
  what Wren said without it counting as his answer. Answering is the big button; replying to a note is on the note.
- **Small in the campaign, whole when opened.** There it's one line under the message: "4 replies" with the seals of
  who's in it, and a mark if any are new to you. Opening it plays it through from the first one you haven't heard.
- **One level deep.** A reply to a reply joins the same thread and says whose note it follows. Voice can't be skimmed,
  so branches inside branches would lose people.
- **It's heard by whoever heard the message.** A thread under a question only the DM hears stays between that player
  and the DM. A thread can't be more open, or more private, than what started it.
- **Alerts go to people in the thread**, when someone replies to them. Nobody else is alerted.

## What it reuses

- **Where recordings live.** Table talk is a recording said to the whole party, so it's kept as any party answer is:
  in the player's own account, in the campaign's space, or at Antiphony if that can't be. Antiphony needs every
  recording to answer a prompt, so each campaign gets one standing "At the table" prompt in `campaignSpace`, made the
  first time somebody talks, as secrets have (`use-cases/secrets.ts`). Saving,
  reading and deleting work as they do for answers. It must not be listed as a question anyone still has to answer.
- **What replies to what.** The recording's own record can say it: Antiphony's posts carry `reply.root` and
  `reply.parent`, and today Bardcast sets both to the question. The root stays the question or the standing prompt,
  and the parent becomes the note it follows. Bardcast keeps the same beside its uri. Check first that Antiphony takes
  a parent that lives in another player's account. If a note is deleted, its thread shows a gap and carries on.
- **Not an answer.** Talk under a question must be told apart from answers wherever they're read (`whoAnswered`,
  `ingestReplies`, the chapter), or a joke would mark someone as having had their turn.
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
5. **Threads or one long chat?** Proposed: both, as above. A quick remark goes in the campaign's chat, and a reply
   goes under what it's about. The hold-to-talk button always says which: "To the table", or "Reply to Bram".

## Order

1. **The chat.** The campaign's page as one chat of what already exists, each question a thread with its answers
   inside, notes that play through, and the question waiting on you held at the bottom. No new data.
2. **Talking.** The hold-to-talk button, the standing prompt, replying to any message, and the "as Wren" switch.
3. **The DM in the same chat.** They ask by talking, and the one next step (ask, wait, write, listen, share) sits
   at the top. The console keeps the settings.
4. **Into the story.** What's said in character feeds the next chapter, and quick reactions with your seal.

## Watch for

- A chat that's long: load the newest first and page back. Signed links last under an hour, so fetch a note's link
  when it's played.
- Every note is transcribed, which costs something each time. Keep the 90-second limit.
- A player who leaves takes their notes with them, so a chat has to read well with gaps.
