# Going live

What has to be true before Bardcast is for strangers, and what each step should teach us. Written 2026-12-23
from the code, the Cloudflare account and the production database. What was built to get here is in
[`docs/build-log.md`](docs/build-log.md).

## Where we are

**Nearly everything is built. The loop has never been run for real.** Production has one campaign with nobody
in it, two characters started and none finished, and no questions sent, chapters written or voices cloned.
Everything we know about play comes from stand-ins: made-up transcripts, a stub writer and a hum for voices.

- **The site is already open.** Anyone with a Bluesky account can sign in and make a character, which Claude helps
  write on Bardcast's own account, with no limit. Hosting, and so chapters and their voices, is by invitation.
- **Both characters in production stopped at the first question.** There was also one failed transcript, a few
  hours before the first of them. We don't know whether they're connected.
- **The keys for the writer, the voices and Antiphony are set.** Alerts have no key, so nobody is offered them.

## Four gates

Each one is a test with people in it. Don't build past a gate until it's been passed: what it shows decides
what's worth building.

| Gate | Who | Passed when |
| --- | --- | --- |
| **1. One real episode** | You as the DM, and one friend | A chapter plays in your friend's cloned voice, on both phones, and you'd send it to someone |
| **2. One real party** | You and three or four friends, three chapters | They answer without you chasing them, and ask when the next one is |
| **3. Someone else's party** | Two or three DMs you know, by invitation | They get to chapter 2 without your help |
| **4. Open** | Anyone | The list below is done, and costs per chapter are known and capped |

## Technical

**Before gate 1**
- [ ] Find out why a transcript failed on 2026-12-22, and finish one character with a real account on an iPhone,
      including the recording surviving sign-in and the character reaching your own account.
- [x] Only people on a list can host, and only whoever runs Bardcast can change it (on their You page).
      Playing stays open to anyone they invite.
- [ ] Set `VAPID_PRIVATE_KEY` (alerts), and choose `ELEVENLABS_NARRATOR_VOICE_ID`.
- [x] Turn on Email Routing for `support@bardcast.app`.
- [x] Say on "Your data" that Claude (Anthropic) writes the questions and chapters, and what it's sent.

**Before gate 2**
- [ ] Write and voice chapters in the background (Cloudflare Queues or Workflows). Today it all happens while the
      DM's page waits, so locking the phone can lose the chapter. The 15-minute sweep only frees a stuck one.
- [ ] Record what each chapter costs and how long it takes, by step.
- [ ] A copy of the database restored once, to prove we can.

**Before gate 4**
- [ ] Limits per person and per campaign on characters, chapters and voices, and a monthly ceiling that stops
      new chapters and tells you.
- [ ] Delete my account: recordings, clone, characters and seats, without writing to support.
- [ ] Something outside Cloudflare that notices the site is down. Our own failure list can't.
- [ ] A security review of who can hear what: spaces, secrets, invites, playback links.
- [ ] ElevenLabs: how many voices the plan holds (each player uses one), and its licence for this use.

## Product

**Before gate 1**
- [ ] Making a character on the new stage layout. It's the next thing someone sees after the mist, and the
      layout changes under them.

**Before gate 2**
- [ ] Campaigns on the new layout, with the question on a card above the recorder.
- [x] Nobody has to have their voice cloned to play (choice 3), and the DM sees whose answer is missing. Somebody who
      takes their clone back gets a stock voice.
- [ ] Listen to the stock voices and the narrator's. ElevenLabs ended its default voices on 2026-12-31, and the
      narrator's is one of its older ones unless `ELEVENLABS_NARRATOR_VOICE_ID` is set.
- [ ] What happens when someone goes quiet. Today one silent player stops the chapter for everyone.

**Before gate 3**
- [ ] A DM's first ten minutes, with nobody explaining it: host, invite, first question, first chapter.
- [ ] Joining from an invitation, watched with someone who has no Bluesky account.

**Before gate 4**
- [ ] Terms, a privacy page and a minimum age. Have a lawyer look at voice cloning in particular: some places
      treat voices as biometric data.
- [ ] Reporting something, and removing someone from a campaign.
- [ ] Accessibility by hand: VoiceOver on an iPhone, and a keyboard on a computer.

## Content and story

**Before gate 1**
- [ ] The narrator's voice (today the DM's own clone if they have one, otherwise a stock default), and a short note on how it talks, in `docs/brand.md`.
- [ ] Read five chapters from the real writer before voicing any. Do they use what players said? Does each
      character sound like their player? Would you keep listening?

**Before gate 2**
- [ ] One campaign written to be played: a premise, four chapters of outline, the first questions. The Green
      Knight is written, but the writer never sees it: chapters come from the campaign's title and premise,
      what players said, and the DM's note.
- [ ] Chapter length, set by listening. The writer aims for 5 to 10 minutes; nobody has heard one.
- [ ] Tune how quickly character creation decides (`SETTLE_AT`, `MAX_TURNS`) from real conversations.

**Before gate 3**
- [ ] Three starter campaigns to choose from, so a DM needn't write a premise.
- [ ] What the writer won't do: a short content rule, and lines a party can set for itself.

**Before gate 4**
- [ ] The seven clips for the home page (`docs/home-recordings.md`), and one real episode to listen to there,
      from people who've said yes.

## Choices to confirm

Things we decided by reasoning. Each has a gate that can prove it wrong.

| # | We chose | Because | Watch for | Gate |
| --- | --- | --- | --- | --- |
| 1 | Cloned voices are the point | It's *them* in the story | They wince, or it sounds like nobody. Try the same chapter in stock voices | 1 |
| 2 | Players answer out loud, in 90 seconds | Voice carries character | How many tap "Type instead", and why | 1, 2 |
| 3 | Everyone's asked for their voice before an episode, and a no means a stock one. **Decided 2027-01-02**, replacing no stock voices for players | Your friends should hear you, but one no shouldn't stop everybody | How many say no, and whether the episode still feels like theirs. They're asked when an episode is next, not while making a character | 2 |
| 4 | One answer each is enough to start ("Quick start") | A quick first episode beats a good one | Chapter 1 characters who could be anybody | 1, 2 |
| 5 | Sign-in is an AT Protocol account. **Confirmed 2026-12-23** | It's an AT Protocol product: your character is saved to your own account | Where friends without one get stuck, so we can help them make one | 2, 3 |
| 6 | Try it before signing in: the chapter, then the mist | They've already begun | Whether they finish the chapter, and come back after signing in | 3 |
| 7 | On your own time, not together | Nobody can find three hours | Days between questions and answers, and the story going cold | 2 |
| 8 | A DM reads the script before anyone hears it | Trust | Whether it's a joy or a chore. If a chore, let Bardcast run the game | 2, 3 |
| 9 | The tavern is home | It's a place, not a dashboard | People who use only the menu | 2 |
| 10 | Dice decide, and failing is a setback | Stakes without losing anyone | Whether players notice the rolls at all | 2 |
| 11 | Only the party hears an episode. **Confirmed 2026-12-23** | It's private play | Whether they ask to send it to someone | 2 |

There are no analytics, so gates 1 to 3 are you watching and asking. Counting people through the chapter, the
mist and creation, with nothing about who they are, is worth deciding before gate 3.

## Not until after gate 2

Good ideas that would be guesses today: soft music (it has to stop before a microphone opens, or it ends up
in the recording and the voice clone); sharing an episode when everyone in the party says yes; the road, the camp and the map (`docs/places.md`); the Keeper and the
stranger (`docs/arrival.md`); a log of what's happened; play by text message; Atmosphere Groups; hosting our own
spaces; publishing the lexicons; Bluesky communities; campaigns with fixed characters.
