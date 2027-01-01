# Deleting a campaign

**Built (2027-01-01), all three steps:** a DM can delete a campaign and bring it back, until it goes everyone who was in it can
download the chapters and choose what goes from their own account (`use-cases/deleting.ts`), and after seven days it's deleted for
good (`use-cases/delete-for-good.ts`). Not yet tried against the real Antiphony, Bouncer or anybody's account.
Leaving a campaign (`use-cases/leaving.ts`) has the same rules.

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

- **Only the DM can delete a campaign, or bring it back.** It comes back without whoever has left the chat since, and ended if three others are
  running there by then (`docs/chats.md`).
- **The DM is told first what will go:** how many chapters and recordings, and how many recordings are only at Antiphony. Those
  have no other copy, so they're gone for good.
- **From then on nobody can open it.** Its chat, and the chat's invites, carry on without it. The DM sees it in their list as deleted, with the date it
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

From then on nobody can bring it back or save anything from it. The job (`deleteForGood`) runs in the Worker's 15-minute schedule,
and starts an hour after that, so nothing anybody began at the last moment is still going. It can stop anywhere: each run carries on
from what's left. **It deletes what Antiphony says it still has,** not only what we noted down: two answers sent at once can each have
made a copy of a question, and we only kept one. In this order:

1. The chapters' audio, from R2.
2. Antiphony's copies of what's in people's own accounts, space by space. The accounts aren't touched.
3. The questions and chapters at Antiphony. Deleting one deletes every reply to it, so the answers needn't be looked up.
4. The spaces they were in, which Antiphony only deletes once they're empty.
5. Each account space's policy at Bouncer, once Antiphony has nothing from it (see "Hiding it").
6. Our rows, all at once (`forgetCampaign`). They say which spaces there are, so they're last.

**A long campaign takes a while.** Antiphony takes about twenty deletes a minute from all of Bardcast, so a run does eight: a campaign
with 500 recordings in accounts takes most of a day. Nobody can reach it meanwhile. If something fails, whoever runs Bardcast is told
("Deleting a campaign for good") and the next run tries again.

A chapter can't save a row again afterwards: none has been started for a week.

| Goes | Stays |
|---|---|
| `campaign_actions`, `campaign_seats`, `chapters`, `prompts`, `question_copies` (by question), `places`, `heard_chapters`, `whispers`, `private_spaces`, `space_keys` (this campaign's), `kept_answers`, `table_talk`, `access_changes`, `chat_campaigns` (and the chat, if that leaves it with no campaign and nobody in it), `campaigns`, `deleted_campaigns` | `characters`, `sheet_versions`, `character_behaviors`, `voice_profiles`, `seal_imprints`, `creations`, `space_keys` with no campaign, `publications`, `handles`, `hosts`, `push_subscriptions`, `to_forget`, `failures` |

A test fails when a new table has a `campaign_id` and this doesn't delete from it.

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
3. **Built.** The clean-up job. To see it with the test users, delete a campaign as Dana and press "A week later" where you choose
   who to be ([`test-users.md`](test-users.md)). It's all stand-ins there, so the first real one is worth watching.
