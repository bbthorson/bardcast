# Recording the home page

The home page plays a short chapter: one opening and six endings, each 13 to 17 seconds. The words are in
`apps/web/src/screens/landing/demo.ts`. Until a clip is there, its words go by at the same pace.

## Voices

Four of them: the narrator, Mara, Tomas, and the voice in the mist. Use stock voices whose licence covers
a public web page, or people who've said yes in writing to being on one. **Never a player's clone.**

## The seven clips

| File | Where the words are |
| --- | --- |
| `open.mp3` | `COLD_OPEN` |
| `hide-success.mp3`, `hide-setback.mp3` | "Snuff the lantern and stay hidden" |
| `call-success.mp3`, `call-setback.mp3` | "Call out and catch up to the party" |
| `answer-success.mp3`, `answer-setback.mp3` | "Answer the voice" |

## Putting them in

1. Export each as a mono MP3 and put it in `apps/web/public/demo/`.
2. In `demo.ts`, add `audio: "/demo/open.mp3"` to that scene, set `seconds` to its length, and each
   line's `at` to the second it starts.
3. Set `WALK_FROM`, `SKIP_FROM` and `MIST_FROM` if the lines where they set off, where "Skip" appears or where the
   mist comes down have moved.

Pressing "Hide behind some rocks" then plays the opening. Keep it to 20 seconds; a test checks. With reduced motion
the opening is skipped, so its clip isn't heard.
