# Deleting a campaign

**Steps 1 and 2 are built (2027-01-01):** a DM can delete a campaign and bring it back, and until it goes everyone who was in it
can download the chapters and choose what goes from their own account (`use-cases/deleting.ts`). Step 3 isn't: **the campaign
itself is never deleted for good yet**, so for now one can still be brought back after its seven days. Leaving a campaign (`use-cases/leaving.ts`) has the same rules.

## Decided

1. **Players keep what's in their own accounts.** Deleting a campaign removes it from Bardcast and deletes Antiphony's copies.
   A recording in a player's account goes only if that player chooses.
2. **It's hidden at once, and deleted for good after seven days.** Until then it can be brought back. One person is deleting
   something the whole group shares.
3. **The DM's own questions, which are in the DM's account, are kept unless the DM says so:** the same choice players get.
4. **The spaces in the DM's account stay, with nobody let in.** Bardcast asks to create them, not delete them
   (`adapters/atproto/scopes.ts`), and deleting them would mean asking every DM for another permission. It wouldn't delete
   players' recordings ([`spaces-beta-readiness.md`](spaces-beta-readiness.md)), and the address could never be used again.
5. **Players can download the chapters during the seven days.** They're the group's, and they go for everyone.

This isn't the same as a campaign ending, when nothing is deleted and the party can still listen
([`campaign-recordings.md`](campaign-recordings.md)).

## What people see

- **Only the DM can delete a campaign, or bring it back.**
- **The DM is told first what will go:** how many chapters and recordings, and how many recordings are only at Antiphony. Those
  have no other copy, so they're gone for good.
- **From then on nobody can open it,** and its invites stop working. The DM sees it in their list as deleted, with the date it
  goes and a way to bring it back.
- **Every player is alerted,** with that date, and sees it in their list as deleted too. "Chapters and recordings" there has the
  chapters to download, and lets them have their recordings deleted from their own account. They have to choose in those seven days:
  afterwards Bardcast no longer knows which recordings they were.
- **That's done at once, and can't be undone,** even if the campaign comes back. The DM's choice covers their questions too.
- **Characters stay,** with their sheets, traits and voices. They belong to the player.

## How it works

### Hiding it

- **When it was deleted is saved apart from the campaign** (`deleted_campaigns`), and `Store.getCampaign` and `listCampaigns` leave
  it out. About 36 places call `getCampaign`, and one that forgot to check would still show it. Only what needs a deleted one
  asks for it, with `getDeletedCampaign`.
- **Work already under way can't bring it back.** Plenty of it reads the campaign, changes it and saves it, and `putCampaign` can't
  touch that table. A chapter that finishes meanwhile is saved, and is there if the campaign comes back, but isn't announced.
- **Bouncer is told that only Bardcast may read its spaces, and nobody may write** (`whoMayUse`). It answers the DM's account host
  from its own copy, so hiding alone would leave everyone's access in place. Their policies aren't deleted yet: that would shut
  Bardcast out too, and Antiphony's hourly look at them (`recheckSpaces`) would fail each time. Undo sends the usual ones again.
- **The DM can always open their own spaces** with another app: an account host lets a space's owner in without asking.

### Saving and choosing, until then

- **Only these reach into a deleted campaign:** `GET …/deleted`, its chapters' audio, and `DELETE …/deleted/mine`. They're for
  whoever was in it, and each person sees only their own counts and the chapters they could already hear (a draft is the DM's).
- **Recordings are deleted from the account first, and our list of them last,** so one that stops partway can be tried again. What
  they'd said then goes from the chat and from Antiphony, as when somebody leaves. `use-cases/said.ts` is shared with leaving.
- **A DM's questions** are deleted from their account with their copies in players' private spaces (`questionsInAccount`). We keep
  the text, so if the campaign comes back the questions and the players' answers are still there. `questions_gone` remembers it's done.

### Deleting it, after seven days

A job in the Worker's 15-minute schedule, which can stop anywhere and be run again. The order matters, because the
rows are the only list of what to delete:

1. Write down every recording Antiphony has to delete in `to_forget`, which `forgetWaiting` works through. Antiphony takes about
   twenty deletes a minute from all of Bardcast. If any question can't be looked up, stop and try next time.
2. Delete the chapters' audio from R2 (`chapters/{campaignId}/…`). `AudioStorage` has no delete yet.
3. Delete the questions at Antiphony, once their answers are gone, then its empty spaces. Bardcast only deletes replies today.
4. Delete each space's policy at Bouncer (`deleteSpacePolicy`; the `spacePolicies` port only uses `put`), once Antiphony has nothing
   left from it.
5. Delete the rows, the campaign's own last, and `deleted_campaigns` after that. A chapter still being written would save a row
   again, so saving one has to check that the campaign is there, deleted or not.

| Goes | Stays |
|---|---|
| `campaign_actions`, `campaign_seats`, `chapters`, `prompts`, `question_copies` (by question), `places`, `heard_chapters`, `whispers`, `private_spaces`, `space_keys` (this campaign's), `kept_answers`, `table_talk`, `access_changes`, `campaign_invites`, `campaigns`, `deleted_campaigns` | `characters`, `sheet_versions`, `character_behaviors`, `voice_profiles`, `seal_imprints`, `creations`, `space_keys` with no campaign, `publications`, `handles`, `hosts`, `push_subscriptions`, `to_forget`, `failures` |

A test should fail when a new table has a `campaign_id` and this doesn't delete from it.

## Checked before building

Read in Bouncer's and Antiphony's code on 2027-01-01, not tried on real accounts.

- **Bouncer lets nobody in once a policy is deleted,** and asks nobody else. Except anyone the DM has allowed there themselves,
  which Bardcast never does.
- **The DM's sign-in may delete their own questions.** Everyone is asked to let Bardcast save and delete in campaigns' spaces and
  private ones, whoever's account they're in (`speakIn` in `scopes.ts`).
- **Deleting a question at Antiphony deletes its audio and transcript too,** unless another post uses the same audio. It won't
  delete a space that still has posts in it.

## Build it in this order

1. **Built.** Hide, undo and the alert, with Bouncer's policies. Useful alone, and nothing is lost if it's wrong.
2. **Built.** The choice players and the DM get, downloading the chapters, and the preview.
3. The clean-up job. Try it on the test copy (`bardcast-test`) first. Nothing is deleted for good until this ships.
