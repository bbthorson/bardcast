# Deleting a campaign

**Draft, 2027-01-01. Nothing here is built.** There's no way to delete a campaign today. Leaving one is built
(`use-cases/leaving.ts`), and this follows the same rules.

## Decided

1. **Players keep what's in their own accounts.** Deleting a campaign removes it from Bardcast and deletes Antiphony's copies.
   A recording in a player's account goes only if that player chooses.
2. **It's hidden at once, and deleted for good after seven days.** Until then it can be brought back. One person is deleting
   something the whole group shares.

This isn't the same as a campaign ending, when nothing is deleted and the party can still listen
([`campaign-recordings.md`](campaign-recordings.md)).

## What people see

- **Only the DM can delete a campaign, or bring it back.**
- **The DM is told first what will go:** how many chapters and recordings, and how many recordings are only at Antiphony. Those
  have no other copy, so they're gone for good. `previewLeaving` counts this for one player already.
- **From then on nobody can open it,** and its invites stop working. The DM sees it in their list as deleted, with the date it
  goes and a way to bring it back.
- **Every player is alerted,** with that date, and can choose to have their recordings deleted from their own account too. They
  have to choose in those seven days: afterwards Bardcast no longer knows which recordings they were.
- **Characters stay,** with their sheets, traits and voices. They belong to the player.

## How it works

### Hiding it

- **Save when it was deleted on the campaign (`deletedAt`), and have `Store.getCampaign` and `listCampaigns` leave it out.**
  About 36 places call `getCampaign`, and one that forgot to check would still show it. Only the delete, undo, choose and clean-up
  steps ask for it by another method.
- **Tell Bouncer.** It answers the DM's account host from its own copy of who may get in. `accessChanged` does nothing when it
  can't find the campaign, so hiding alone would leave everyone's access in place. Delete each space's policy
  (Bouncer has `deleteSpacePolicy`; the `spacePolicies` port only uses `put`), and put them back on undo.
- **Work already under way must not bring it back.** A chapter being written can finish after the campaign is hidden or gone, so
  saving one has to check first.

### Deleting it, after seven days

A job in the Worker's 15-minute schedule, which can stop anywhere and be run again. The order matters, because the
rows are the only list of what to delete:

1. Write down every recording Antiphony has to delete in `to_forget`, which `forgetWaiting` works through. Antiphony takes about
   twenty deletes a minute from all of Bardcast. If any question can't be looked up, stop and try next time.
2. Delete the chapters' audio from R2 (`chapters/{campaignId}/…`). `AudioStorage` has no delete yet.
3. Delete the questions at Antiphony, once their answers are gone, then its empty spaces. Bardcast only deletes replies today.
4. Delete the rows, the campaign's own last.

| Goes | Stays |
|---|---|
| `campaign_actions`, `campaign_seats`, `chapters`, `prompts`, `question_copies` (by question), `places`, `heard_chapters`, `whispers`, `private_spaces`, `space_keys` (this campaign's), `kept_answers`, `table_talk`, `access_changes`, `campaign_invites`, `campaigns` | `characters`, `sheet_versions`, `character_behaviors`, `voice_profiles`, `seal_imprints`, `creations`, `space_keys` with no campaign, `publications`, `handles`, `hosts`, `push_subscriptions`, `to_forget`, `failures` |

A test should fail when a new table has a `campaign_id` and this doesn't delete from it.

## Still to decide

1. **The DM's own questions, which are in the DM's account.** Suggested: the same choice players get, kept unless they say so.
2. **The spaces in the DM's account.** Bardcast asks to create them, not delete them (`adapters/atproto/scopes.ts`).
   Suggested: leave them at first, with nobody let in. Deleting them means asking every DM for another permission. It wouldn't
   delete players' recordings ([`spaces-beta-readiness.md`](spaces-beta-readiness.md)), and the address could never be used again.
3. **Whether players can save the chapters first.** They're the group's, and they go for everyone. Suggested: let players download
   them during the seven days.

## Check before building

- That Bouncer lets nobody in once a policy is deleted, rather than asking somewhere else.
- That the DM's sign-in may delete their own questions from their spaces.
- That deleting a question at Antiphony deletes its audio too.

## Build it in this order

1. Hide, undo and the alert, with Bouncer's policies. Useful alone, and nothing is lost if it's wrong.
2. The choice players get, and the preview.
3. The clean-up job. Try it on the test copy (`bardcast-test`) first. Nothing is deleted for good until this ships.
