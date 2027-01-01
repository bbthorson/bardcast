# Behavior model, emergent contradictions and secrets

**Status: proposed 2026-12-05.** Only part of §5.1 is built: the DM chooses who hears each
question's answers, and a player can tell the DM a secret. It is Bardcast's half of
a shared design; the schema half (the behavior model, trait axes as evidence,
dated secrets) is Pinakes' [`design/behavior-model-and-secrets.md`](https://github.com/bbthorson/pinakes/blob/main/design/behavior-model-and-secrets.md).
It sets what M5 (chapter generation) is built on, so it should be decided before
M5 starts.

## What we decided

1. **Chapters are generated through Pinakes.** M5's `NarrativeWriter` projects
   the campaign's state into an in-memory Pinakes universe and calls its Scene
   Mode (`sceneRun`) and review (`reviewPrepass`), so the craft rules Pinakes
   enforces apply to Bardcast by construction. Bardcast does not grow a second
   pipeline.
2. **Genre is declared per campaign bundle.** Craft rules are Pinakes'. What a
   genre owes its listener (a tone ceiling, what counts as fair, the trait axes
   that make sense at this kind of table) is declared in the campaign's
   `pinakes.yaml` by Bardcast staff, like the rest of world canon.
3. **A character is a behavior model, not a trait list.** `traits.ts` becomes
   a measuring instrument: it produces evidence, and the behavior model is built
   from the evidence. This grows the existing `BehaviorModel`
   (`packages/domain/src/character.ts`) rather than adding a rival. It is not
   called a voice model because "voice" here means audio: the player's
   voice profile and the cloned voice ElevenLabs renders.
4. **Contradictions are emergent.** Bardcast infers them from play; the player
   does not author or edit them.
5. **Secrets are revealed over a campaign.** The story engine proposes a
   reveal to the DM; the DM decides; the player who holds the secret can veto.
6. **A player may absorb an inferred contradiction** into their own sheet when
   they bring progress home (§4). It is offered, never applied.
7. **A player may start a secret** by whispering to the DM unprompted (§5.1).

## 1. Why `traits.ts` isn't enough

`Trait` is one `value` and one `confidence` per axis. Against a well-made
character that loses most of what makes them write well:

| A character has | `traits.ts` holds |
|---|---|
| Different voices in different registers (with strangers, with friends, under pressure) | One value per axis |
| Either/or under pressure ("presses one question" *or* "the anger breaks") | One `under_pressure` value |
| A contradiction: a surface, a hidden half, and how the hidden half shows | Nothing |
| Silences: what they won't talk about | Nothing |
| An arc | One value per seat, undated |
| Exemplar lines | `BehaviorModel.exemplars`, unconnected to traits or registers |

There is also a quiet loss: the decision model returns calibrated probabilities
across every option, and `inferTraits` keeps only the top one.
`inferTraits` also batches all of a round's transcripts into one call, so
which reply showed what is lost too.

## 2. Registers on prompts

A contradiction is a divergence between registers, so every reply must say
which register it was spoken in. The DM already sets the scene; `Prompt` gains
the register the scene puts the characters in:

```ts
/** How the scene asks the characters to speak. Keys come from the campaign's declared registers. */
register: z.string().max(40).optional(),
```

Unset means unknown, and a reply to an unset prompt is evidence about the
character but not about any register. The decision model may *suggest* a
register for the DM console, but nothing is inferred from a guessed register:
evidence built on a guess about a guess is how false contradictions start.

## 3. Traits as evidence

`inferTraits` changes in three ways:

1. **One observation per reply**, not per batch, tagged with the prompt's
   register.
2. **The whole distribution is kept**, not the top option.
3. **The axes come from the campaign's declared genre** (decision 2), not a
   global list. The current eight become the default for quest campaigns.
   Ability scores stay reserved: they are never inferred.

Observations are append-only. The seat's traits, and the readiness gate's
counts, are derived from them, the way hit points are derived from the action
log. The readiness gate keeps its meaning ("enough signal") but counts
observations with a clear answer per axis rather than one confidence.

## 4. Emergent contradictions

A contradiction is proposed when, on the same axis, two registers'
distributions diverge **and the divergence holds**: a minimum number of
observations in each register, and a distance that stays over a threshold as
observations accrue. Both numbers are tuned on real play; there are no
defaults, because a number nobody chose would look like data.

- **It lives on the seat.** It describes how the character played at this
  table.
- **The player may take it home.** When a seat closes and the player brings
  progress home (decision 9 of [`character-creation.md`](character-creation.md)),
  each standing inferred contradiction is offered alongside levels and gear.
  Accepted, it joins the next sheet version, still marked inferred and now
  confirmed by the player, so it is permanent from then on. Declined, it stays
  with the closed seat, and the next table starts fresh.
- **It is revisable.** Unlike a sheet version, an inferred contradiction can
  fade: if later observations close the gap, it is withdrawn. The observations
  stay; the inference is recomputed.
- **The player sees it but doesn't edit it.** It shows on the character's card
  as something the table has noticed. The player's agency is in play, not in a
  form.
- **In generation** it is labelled inferred, and the writer treats it as
  advisory, the way Pinakes treats affect.

## 5. Secrets

### 5.1 Where a secret is told

A campaign's prompts and replies go into `campaignSpace(campaignId)`, which the
whole party can read. A secret told there is out on arrival, whatever the
prompt's `audience` says. So a secret needs a narrower place: a **whisper**, a
prompt from the DM to one player whose reply only the DM, that player and
Bardcast can read.

That means a new space type, one per (campaign, player), with the same
managing-app policy as the campaign space. Its key and type are sealed into
every URI in it, so it must be decided before any recording is kept, along with
the open question in `use-cases/space-access.ts` about which clients may read
campaign audio. See [`spaces-beta-readiness.md`](spaces-beta-readiness.md).

**Built so far: `Prompt.heardBy`.** The DM picks, per question, whether the whole party can hear the
answers or only the DM. Players are told before they record, and it can't change afterwards. Bardcast
enforces it on every read, and what only the DM hears never sits in the campaign space
(`use-cases/private-questions.ts`, 2026-12-23). A question put to one player alone lives in their
whisper space with its answer. One the DM asks several players is kept in the DM's own whisper space,
and each player answers a copy of it in theirs, made when they first answer (so someone who joins
later can too). It's still one question to everyone: the app only ever sees the original. DM-only answers are played to the DM and their own player, their
quotes are hidden from everyone else (`openBehavior`), and until there are reveals (§5.3) and a leak
gate (§5.4) they never reach the chapter writer. They do still shape traits. The DM can put a
secret in play through the chapter note.

**A player can whisper first.** Secrets don't only come from DM whispers: a
player may tell the DM something about their character unprompted. Antiphony
requires every reply to name the prompt it answers, so the cheapest way is a
**standing whisper prompt**: one open prompt per player in their whisper space,
created with the space, that the player can answer at any time. It needs no
change to Antiphony; a new prompt-less post type would.

**Since 2026-12-25** the whisper space is in the DM's account, and a secret needs no standing prompt there
([`play.md`](play.md), "Spaces"). What follows is how it works at Antiphony, for whoever's account can't.

**Built 2026-12-22.** The whisper space is `app.bardcast.space.whisper`, keyed `{campaignId}:{did}`
(`whisperSpace`; the key has since become random and Bardcast keeps whose it is), and `checkSpaceAccess` opens it to that player and the DM. The standing prompt is
made the first time a player tells a secret (`use-cases/secrets.ts`), not with the space.

A secret is an offer. The DM doesn't have to take it: nothing waits on them, it feeds no trait or
quote, and the player isn't told whether it was used. To take one, the DM adds its words to the
chapter note and edits them. The player is told before recording that the DM may put it in the story,
which stands in for the veto (§5.3) until reveals are built.

### 5.2 What a secret is

A secret is a Pinakes secret (holder, terms, who knows it and since when, the
reveal point) projected from Bardcast's store. Whispers are its usual source,
and the hidden half of an emergent contradiction is often the same thing seen
from the other side: the character is one way in front of the party and
another way alone with the DM. When the two line up, the contradiction's
hidden half points at the secret, and both share its reveal rules.

### 5.3 Reveals

1. The story engine **proposes** a reveal while planning a chapter, as an
   `awaiting_input` pause ([`story-engine.md`](story-engine.md) §2): which
   secret, to whom (the party, or one character), and why now.
2. The **DM decides**: accept, defer or reject.
3. The **holding player can veto** an accepted reveal before the chapter is
   generated. A veto defers it; it doesn't delete the secret.
4. On an accepted, unvetoed reveal, the secret's `knownBy` (or its reveal point)
   is updated as a new event, and the next chapter may use it.

### 5.4 The leak gate

The whole party hears every chapter. Before a chapter is rendered in cloned
voices, Pinakes' leak check runs over the generated script against every
secret still held from its audience. A leak over the threshold fails the
chapter back to the writer with the secret and the line, and the chapter is not
rendered. This fails closed: if the check can't run, the chapter isn't
rendered.

## 6. Build order

1. `Prompt.register`, and per-reply observations with full distributions
   (§2–3). Small, and useful even without the rest.
2. ~~The whisper space (§5.1).~~ Built.
3. Projection of seats, observations and secrets into a Pinakes universe, on the
   Pinakes version that ships the behavior model.
4. M5 on `sceneRun`, with the leak gate (§5.4).
5. Emergent contradictions (§4) and reveal proposals (§5.3), once there is real
   play to tune them on.

## 7. Open questions

1. **Observations: Pinakes record type or app state?** A record is auditable
   and portable; app state is private and revisable.
2. **Partial reveals.** Is "one other character finds out" enough, or does the
   engine need a glimpse the listener catches before it's named?
