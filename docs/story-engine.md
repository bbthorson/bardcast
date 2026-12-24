# Bardcast story engine

The content model and generation design. Decisions recorded 2026-06-24. This is
the spec the `NarrativeWriter` and related ports will be built against — today
they're stubs marked `TODO(bardcast)`.

## 1. Content library — four kinds of canon, one format

Everything is modeled as **OKF concepts** (markdown + frontmatter `type`), per
[`universe-starter-kit/protocol/KNOWLEDGE_FORMAT.md`](https://github.com/bbthorson/universe-starter-kit/blob/main/protocol/KNOWLEDGE_FORMAT.md)
(the conventions extracted from the `supper_club_secrets` precedent). Four roles:

| Canon | Role | Authored by | Mutability |
|---|---|---|---|
| **World** | places, factions, NPCs, items, lore | **Bardcast staff** (licensing-reviewed) | static |
| **Quest** | the arc/module: objectives, beats, the spine | **Bardcast staff** | semi-static |
| **Character** | the player characters: the player's own sheet, plus a seat at this table (traits, behavior, voice) | *made by the player; the seat grows from replies and play* | grows |
| **Chapter** | generated output (prose + events) | *generated*, becomes new canon | append |

**Governance (v1):** world + quest canon are staff-authored and licensing-reviewed,
seeded from vetted public-domain material. They are **read-only to DM clients** — no
canon-editing UI, no user-generated-lore licensing exposure. The **DM steers** the
quest (sets scenes, paces beats, picks which thread to pull) but does not author
world lore. DM/player world-building is deferred to a later version.

**Storage:** staff seed bundles live as OKF in a vetted content catalog. Per-campaign
**character + chapter canon** live in the orchestrator `Store`, projected to OKF for
the writer's context. "Story drives the data" holds for character/chapter canon:
replies and generated chapters are the source; records are the projection. Characters
split in two (`character-creation.md`): the player's own **sheet** (immutable versions,
in their repo) and the campaign's **seat** branched from it, whose hit points,
conditions and items come from the campaign's append-only **action log**.

## 2. Generation — replies are anchors, the chapter is an expansion

Player replies are **fixed points the writer must honor**, not the whole script.
Example (Chapter 1, "the party meets"): the DM prompts "you walk into the bar and
see X — what do you do?" and "a stranger offers a quest — what are you thinking?".
The handful of replies pin down *who each character is and one choice they made*.
The generated chapter extends **well past** them — connective tissue, NPC behavior,
description, consequences — invented within the curated world/quest canon and
consistent with character canon.

**Staged pipeline** (not single-shot — single-shot drifts on continuity and can't
reliably produce in-voice, speaker-separated output):

1. **Plan** — given quest beat + this round's player replies + recent state, outline the chapter's beats.
2. **Resolve** — run each beat's action through the dice engine (§3).
3. **Draft** — prose scene by scene, grounded in canon, honoring the replies as canonical.
4. **Voice** — assign dialogue to characters using their behavior exemplars so they sound like themselves.
5. **Script** — emit a **speaker-tagged script** (see §5), not freeform text.
6. **Extract** — pull `stateEvent` beats and advance character/chapter canon.

**Grounding:** feed the writer a compact *story state* (recent stateEvents, current
quest beat, location) plus **RAG over the OKF canon** for relevant lore — not the
whole corpus (token budget).

**Whose thoughts we hear** (decided 2026-12-24): each chapter has one point-of-view character, and the narrator
tells only their thoughts. It goes round the party, skipping anyone who didn't answer this round
(`chapterLead`), and the DM's note can ask for somebody else. It isn't a lead role: every player character speaks
and changes something in every chapter. The narrator is the DM talking to them, so it's "Wren, the rope gives
under your hand", in the present tense.

**It's audio:** a character's physical tell has to be something a listener can hear (a sound, a breath, a pause), and a
line's `direction` is only how it's said. The narrator's rules live once, in
`adapters/anthropic/narrator-style.ts`, for the questions and the chapters alike.

**Human-in-the-loop:** any stage may **pause** and emit an `awaiting_input` state —
either "DM, decide X" or "we need <character>'s reaction, send this prompt." This
makes the prompt loop and the generation loop the **same loop**: generation can
request more player audio or a DM decision mid-chapter.

## 3. Resolution & randomness — seeded dice

Randomness is core: good ideas should sometimes fall through, and outcomes shouldn't
be foreordained.

- **System:** explicit dice on the **D&D SRD 5.2 (CC-BY-4.0)** (5.1 until 2026-10-07; see character-creation.md) — a vetted, licensable
  resolution system (ability checks, DCs, advantage). No need to invent mechanics.
- **The loop that makes it cohere** (revised 2026-10-07): *player replies → who the
  character is → what they attempt; the sheet → the modifier → the outcome.* Roll
  modifiers come from the sheet's ability scores and proficiencies (5e numbers the
  player placed), as played at this table (`playSeat`, `modifierFor`). Reply-inferred
  traits are personality: they steer what the writer has a character *try*, not the
  numbers on the roll. Open idea, not decided: let Clef read a character's traits
  against an action and pick advantage, normal or disadvantage, keeping the die
  itself deterministic.
- **Determinism:** a **seeded PRNG**; each beat derives a sub-seed from a stored
  master seed. The **roll log** (seed, check, DC, result) is persisted on the
  chapter — so any run is reproducible and any branch replayable. (Narrating the
  rolls can be part of the charm.) The rolls that mattered also land on the
  campaign's **actions**, committed when the chapter is finished, so backtracked
  branches never reach the log (`character-creation.md`, "Actions").
- **Status:** `abilityCheck` (`packages/domain/src/resolution.ts`) is built and tested
  but not yet called by chapter generation, which writes an empty `rollLog`.

## 4. Outcomes, safety, and backtracking

- **Failure defaults to a setback, not death** — injury, capture, a lost item, a
  closed door. Keeps stakes real and the branch tree shallow.
- **Death is a hard constraint** that triggers rollback. When a branch reaches a
  forbidden outcome (a PC death we don't want), **backtrack to the most recent beat
  where a character had a real alternative** (a *decision node*, not just any beat),
  discard the fatal branch, and try another path. This is backtracking search over a
  narrative tree, with player-agency points as the branch points.
- **Backtrack policy:**
  - *Minor* — auto-resolve (re-roll or writer picks a safer intent).
  - *Character-ending* — **escalate to the DM/players** as a real choice ("spend a
    resource? make a different call?"). "You almost died" becomes a feature the table
    experiences, not a hidden retry.
- **Termination:** cap backtrack attempts per decision node; if exhausted, escalate
  to the DM rather than loop.

## 5. Implications for the data model / code (build TODOs)

Done (in `@bardcast/domain`):

- `Chapter` has a structured **`script`** (`{ speaker, text }` lines, `speaker` a
  character id or `"narrator"`); the `AudioRenderer` maps each line to an
  ElevenLabs `voice_id`, and the readable transcript is a render of the script.
- `Chapter` has a **`rollLog`**, a **`seed`**, and **`beats`** (with decision nodes)
  for rollback; `ChapterStatus` has **`awaiting_input`**.
- The **action log** (`campaign.action`) and seat state replay; AC and attacks
  will read equipped items from `@bardcast/srd`.

Still to build:

- `NarrativeWriter` port likely splits into staged steps; add a **resolution
  service** (dice + SRD checks, writing actions) and a **director/backtrack policy**
  component.
- `suggestPrompts` is powered by the writer's open quest threads + readiness gaps —
  the same staged writer drives both ends of the loop.
