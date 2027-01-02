# Test users

People to sign in as, so the whole app can be tried without real accounts or paid services.

```bash
npm run dev:test-users
```

That starts the app at `http://localhost:5175` and a page to choose who to be at
`http://localhost:8787/atproto/as`. You can also sign in from the app as usual, with any of these handles.
"Create an account" leads to the same page.

| Handle | Where they are |
|---|---|
| `dana.bardcast.test` | Runs The Thornwood Vigil. Has heard one secret, is told when something breaks, and says who else can host |
| `wren.bardcast.test` | Plays in it. Two questions waiting, a character saved in their own account, and a line left at the fire |
| `bram.bardcast.test` | Plays in it. Has answered, but their account needs them to sign in again (doing so finishes the save) |
| `cara.bardcast.test` | Partway through making a first character |
| `ilsa.bardcast.test` | Has a character and no campaign |
| `noor.bardcast.test` | Brand new |

Any other name ending in `.bardcast.test` signs in as somebody new. To be two people at once, use a second
browser or a private window. "Start over", on the page where you choose, puts everyone back where they
began; so does restarting it on your own machine. "A week later" deletes for good whatever campaigns their DM has deleted.

## The test copy

The same thing, online, for trying on a phone or with friends: `https://bardcast-test.bbthorson.workers.dev`.
It asks for a password once per device. Choose who to be at `/atproto/as`.

It's a Worker of its own (`wrangler.test-copy.jsonc`, `services/orchestrator/src/test-users/worker.ts`), and
keeps everything in one Durable Object. It shares no data, storage or keys with the real Bardcast. Everyone
using it is in the same story, so "Start over" starts over for everybody. An invitation lasts 14 days, as in
the real one: after that, start over or make a new one as Dana.

- **Update it:** `npm run deploy:test-copy`. Merging to `main` doesn't.
- **Change the password:** `npx wrangler secret put TEST_PASSWORD -c wrangler.test-copy.jsonc`. Everyone has to
  enter the new one. With none set, nobody gets in.
- **Take it down:** `npx wrangler delete -c wrangler.test-copy.jsonc`.

## What's real and what isn't

The app, the routes, the rules about who may hear what, and your recordings (kept, and played
back) are real. These are stand-ins (`services/orchestrator/src/test-users/stand-ins.ts`):

- **Sign-in** takes your word for who you are. Try real AT Protocol sign-in with a real account.
- **Transcripts.** Nobody hears your words: a spoken answer gets a ready-made line. Type to choose them.
- **Reading a character** looks for the words themselves, so "an elf ranger" settles both.
- **Chapters** use the stub writer, and the voices are a hum.
- **Recordings "in their own account"** are kept with the rest. Someone whose account needs them to sign in again has theirs kept by Antiphony.
- **Alerts** aren't sent. The "account" a character is saved to is a list at `/test-users/accounts/{did}`.

After you sign in, the app looks up the made-up account's picture on Bluesky and is told there isn't one. That
400 in the browser console is expected.

## Keeping it away from the real one

Anyone who gets in can be anyone. So on your machine it only listens on `localhost` and won't start with
`NODE_ENV=production`; the test copy is behind its password, pages and all; and a test fails if anything
outside the folder mentions it, or if the test copy is given any of the real one's storage. Don't put
anything private in either.

To change who there is, edit `TEST_USERS` and the steps after it in
`services/orchestrator/src/test-users/index.ts`. They're set up through the app's own routes, so a test user
can't be somewhere a real player couldn't get to.
