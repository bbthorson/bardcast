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
| `dana.bardcast.test` | Runs The Thornwood Vigil. Has heard one secret, and is told when something breaks |
| `wren.bardcast.test` | Plays in it. Two questions waiting, and a character saved in their own account |
| `bram.bardcast.test` | Plays in it. Has answered, but their account needs them to sign in again (doing so finishes the save) |
| `cara.bardcast.test` | Partway through making a first character |
| `ilsa.bardcast.test` | Has a character and no campaign |
| `noor.bardcast.test` | Brand new |

Any other name ending in `.bardcast.test` signs in as somebody new. To be two people at once, use a second
browser or a private window. Restarting puts everyone back where they started.

## What's real and what isn't

The app, the routes, the rules about who may hear what, and your recordings (kept in memory and played
back) are real. These are stand-ins (`services/orchestrator/src/test-users/stand-ins.ts`):

- **Sign-in** takes your word for who you are. Try real AT Protocol sign-in with a real account.
- **Transcripts.** Nobody hears your words: a spoken answer gets a ready-made line. Type to choose them.
- **Reading a character** looks for the words themselves, so "an elf ranger" settles both.
- **Chapters** use the stub writer, and the voices are a hum.
- **Alerts** aren't sent. The "account" a character is saved to is a list at `/test-users/accounts/{did}`.

After you sign in, the app looks up the made-up account's picture on Bluesky and is told there isn't one. That
400 in the browser console is expected.

## Keeping it off the internet

Anyone who reaches this server can be anyone, so it only listens on `localhost`, won't start with
`NODE_ENV=production`, and a test fails if anything outside its folder mentions it.

To change who there is, edit `TEST_USERS` and the steps after it in
`services/orchestrator/src/test-users/index.ts`. They're set up through the app's own routes, so a test user
can't be somewhere a real player couldn't get to.
