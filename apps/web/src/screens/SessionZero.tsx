import { Button, Field, Notice, Page, QuestionSheet, Section, Sheet } from "@bardcast/app-kit";
import { color, voice as lines, voiceColor } from "@bardcast/brand";
import { askedByNarrator, firstImpression, openerOf, isPersonality, optionLabel, placeTemplate, playOwnSheet, type CharacterSheet, type Creation, type CreationAttribute, type CreationView, type FirstImpression } from "@bardcast/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchMyCharacters, joinCampaignApi } from "../api.js";
import { Backdrop } from "../components/Backdrop.js";
import { Fog } from "../components/Fog.js";
import { SheetNumbers } from "../components/SheetNumbers.js";
import { PlaceScene } from "../components/place/PlaceScene.js";
import { creations } from "../creations.js";
import { firstAnswer } from "../firstAnswer.js";
import { useMayHost } from "../hosting.js";
import { useLive } from "../live.js";
import { path } from "../routes.js";
import { Dot, LoadFailed } from "../ui.js";
import type { useVoiceClone } from "../voice.js";
import { CreationWalk, lookOf } from "./CreationWalk.js";
import { InTheMist, Said } from "./Mist.js";
import { ConsentTerms } from "./VoiceClone.js";
import { stillToGo, walked } from "./walkProgress.js";
import { voiceSoFar, walkVoice, type WalkVoice } from "./walkVoice.js";
import { RevealCard } from "./RevealCard.js";

/** How often to check back while the narrator listens to an answer, in case we aren't told (live.ts). */
const POLL_MS = 4000;
/** After this long, stop asking the player to just wait. */
const SLOW_MS = 25_000;
/** From keeping the character to being in the room: the steps to the door, and through it. */
const GOING_IN_MS = 1400;

type Voice = ReturnType<typeof useVoiceClone>;

/**
 * Session zero (docs/character-creation.md): the narrator asks, the player
 * answers out loud (or types), one question at a time, until who they are is
 * settled. Then the review. The same answers build the player's voice, if they
 * say yes to that on the way. All the while whoever they're making walks up to the
 * tavern (CreationWalk), and keeping the character takes them inside. It can
 * take as long as the player likes: everything is saved after each answer, and
 * this screen picks up wherever it was left.
 */
export function SessionZero({
  did,
  id,
  hue,
  voice,
  inviteCode,
  onBack,
  onStartedOver,
  onSeated,
}: {
  did: string;
  id: string;
  /** The player's voice hue: their words are drawn in it. */
  hue: number;
  /** Their voice, which the answers here build too. */
  voice: Voice;
  /** Made for a table: once saved, they take their seat there. */
  inviteCode?: string | undefined;
  onBack: () => void;
  /** They threw this one away and began another. */
  onStartedOver: (id: string) => void;
  onSeated: (campaignId: string) => void;
}) {
  const [view, setShown] = useState<CreationView | null>(null);
  // Several things ask at once, and an older answer can arrive after a newer one.
  const setView = useCallback((next: CreationView) => setShown((now) => (now && next.creation.updatedAt < now.creation.updatedAt ? now : next)), []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [inside, setInside] = useState(false);

  const run = useCallback(
    async (label: string, step: () => Promise<CreationView>) => {
      setBusy(label);
      setError(null);
      try {
        setView(await step());
      } catch (err) {
        setError((err as Error).message);
        // The answer may be saved even though a later step failed: show where things really stand.
        await creations.get(did, id).then(setView, () => undefined);
      } finally {
        setBusy(null);
      }
    },
    [did, id, setView],
  );

  useEffect(() => {
    let cancelled = false;
    creations
      .get(did, id)
      .then((next) => {
        if (!cancelled) {
          setView(next);
          setError(null);
          // Saved on another visit: they're already in there.
          if (next.creation.status === "confirmed") setInside(true);
        }
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, [did, id, setView]);

  const creation = view?.creation;

  // What they said in the mist, before signing in, is the answer to the first question.
  const [carrying, setBringing] = useState<"looking" | "sending" | "stuck" | "nothing">("looking");
  const brought = useRef(false);
  const atStart = Boolean(creation && creation.turns.length === 1 && !creation.turns[0]!.reply);
  const bringing = atStart ? carrying : "nothing";
  const bring = useCallback(async () => {
    const held = await firstAnswer.held();
    if (!held) return setBringing("nothing");
    setBringing("sending");
    try {
      setView(await creations.answer(did, id, held.answer));
      await firstAnswer.drop();
    } catch {
      // It may have arrived even though a later step failed.
      const now = await creations.get(did, id).catch(() => null);
      if (!now?.creation.turns[0]?.reply) return setBringing("stuck");
      setView(now);
      await firstAnswer.drop();
    }
    setBringing("nothing");
  }, [did, id, setView]);
  useEffect(() => {
    if (!atStart || brought.current) return;
    brought.current = true;
    void bring();
  }, [atStart, bring]);

  // Kept just now: they walk in. Someone made for a table goes in there instead, when they join.
  const goingIn = creation?.status === "confirmed" && !inviteCode && !inside;
  useEffect(() => {
    if (!goingIn) return;
    window.scrollTo({ top: 0 });
    const timer = window.setTimeout(() => setInside(true), GOING_IN_MS);
    return () => window.clearTimeout(timer);
  }, [goingIn]);
  const last = creation?.turns.at(-1);
  const unheard = Boolean(last?.reply?.unheard);
  // The next question can be read, and answered, before it has a voice.
  const asking = creation?.status === "talking" ? creation.asking : undefined;
  // An answer is in but not read yet, or the narrator is working out what comes next: check back.
  const thinking = creation?.status === "talking" && view!.next.kind !== "wait" && view!.next.kind !== "pick";
  const listening = thinking || (creation?.status === "talking" && Boolean(last?.reply) && !last?.reading && !unheard);
  const answeredAt = last?.reply?.at;
  // Which answer the checks are failing for, or have been slow for, or the player is replacing.
  const [troubled, setTroubled] = useState<string | null>(null);
  const [slow, setSlow] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  // What comes next won't come by waiting: they can ask for it again.
  const stopped = thinking && !asking && Boolean(last?.reply) && troubled === answeredAt;
  const waiting = listening && !stopped && busy === null;
  const look = useCallback(() => void creations.get(did, id).then(setView, () => undefined), [did, id, setView]);
  useLive(creation?.status === "talking" ? { creation: id } : null, look);
  useEffect(() => {
    if (!waiting || !answeredAt) return;
    let left = false;
    let timer: ReturnType<typeof setTimeout>;
    // One check at a time: moving on can take longer than POLL_MS.
    const check = async () => {
      try {
        const next = await creations.advance(did, id);
        if (left) return;
        setTroubled(null);
        setView(next);
      } catch {
        if (left) return;
        setTroubled(answeredAt);
      }
      timer = setTimeout(() => void check(), POLL_MS);
    };
    timer = setTimeout(() => void check(), POLL_MS);
    // Counted from when they answered, so coming back to an old one doesn't start the wait again.
    const waited = Date.now() - Date.parse(answeredAt);
    const slowTimer = setTimeout(() => setSlow(answeredAt), Math.max(0, SLOW_MS - waited));
    return () => {
      left = true;
      clearTimeout(timer);
      clearTimeout(slowTimer);
    };
  }, [waiting, answeredAt, did, id, setView]);

  const [notNow, setNotNow] = useState(false);
  const voiceStep: WalkVoice = creation && !voice.loading && !voice.loadFailed ? walkVoice(creation, voice.profile, notNow) : "none";
  // Built once, while they look over who they've made, so it's ready by the time they're inside.
  const { trainIvc } = voice;
  const building = useRef(false);
  useEffect(() => {
    if (voiceStep !== "build" || building.current) return;
    building.current = true;
    void trainIvc();
  }, [voiceStep, trainIvc]);

  if (!view || !creation) {
    return (
      <Page back={onBack}>
        {error ? (
          <Notice tone="bad" sheet>
            {error}
          </Notice>
        ) : (
          <p className="type-muted">Loading…</p>
        )}
      </Page>
    );
  }

  const quick = Boolean(inviteCode) && creation.status === "talking";
  const suggest = (as: string) => void run("suggest", () => creations.suggest(did, id, as));
  const picking = view.next.kind === "pick" ? view.next.attribute : null;
  const name = creation.name.confirmed;
  const ink = voiceColor(hue, "vellum");
  const done = creation.turns.filter((t) => t !== last);
  // Nobody can see them until they've said something, and it's been heard.
  const inMist = creation.status === "talking" && creation.turns.length === 1 && (!last?.reply || unheard);
  const impression = creation.status === "talking" ? firstImpression(creation) : null;

  if (inside && !inviteCode) {
    return <InTheTavern did={did} id={id} creation={creation} hue={hue} voice={voice} voiceStep={voiceStep} />;
  }

  return (
    <Page className="pt-0 pb-32.5">
      <CreationWalk id={id} creation={creation} hue={hue} entering={goingIn} />
      <Fog thickness={inMist && bringing !== "sending" ? "thick" : creation.turns.length === 1 ? "thin" : "gone"} />
      {inMist ? (
        bringing === "looking" ? null : bringing === "sending" ? (
          <div role="status">
            <Said opener={openerOf(last?.question)}>Come closer. Let me see you.</Said>
          </div>
        ) : bringing === "stuck" ? (
          <Sheet>
            <h2 className="type-h2">Your answer hasn't reached us yet</h2>
            <p className="type-muted">It's still safe on this device. Try sending it again, or answer afresh.</p>
            <div className="flex flex-wrap gap-3">
              <Button look="candle" onClick={() => void bring()}>
                Send it again
              </Button>
              <Button
                look="quiet"
                onClick={() => {
                  void firstAnswer.drop();
                  setBringing("nothing");
                }}
              >
                Answer again
              </Button>
            </div>
          </Sheet>
        ) : (
          <InTheMist opener={openerOf(last?.question)} invited={Boolean(inviteCode)}>
            {last && (
              <QuestionSheet
                key={last.reply?.at ?? ""}
                asked={askedByNarrator(last)}
                note={unheard ? "We couldn't make out that recording. Try again, or type it." : (error ?? undefined)}
                hear={() => creations.questionAudio(did, id, 0)}
                busy={busy !== null}
                answer={{ typing: { ink, ready: unheard }, onSend: (answer) => run("answer", () => creations.answer(did, id, answer)) }}
              />
            )}
          </InTheMist>
        )
      ) : (
        <>
          <h1 className="type-h1 mb-1">{name ?? (impression ? "There you are." : "Someone new")}</h1>
          <p role="status" className="type-muted mb-2 text-on">
            {goingIn ? "In they go." : stillToGo(walked(creation))}
          </p>
          {!impression && <Settled creation={creation} />}
          {voiceStep === "growing" && <p className="type-small mt-2.5 text-on">{voiceSoFar(creation.turns)}</p>}

          {impression && <Impression impression={impression} busy={busy !== null} onRefuse={(attribute) => run("refuse", () => creations.refuse(did, id, attribute))} />}

          {done.length > 0 && !impression && creation.status === "talking" && (
            <details className="card mt-3.5 px-3.5 py-2.5">
              <summary className="type-meta cursor-pointer">So far · {done.length} {done.length === 1 ? "answer" : "answers"}</summary>
              <ol className="mt-3 flex list-none flex-col gap-3.5">
                {done.map((t, i) => (
                  <li key={i} className="flex flex-col gap-1">
                    <span className="type-small">{t.question}</span>
                    {t.reply?.transcript && <span className="text-button-small" style={{ color: ink }}>“{t.reply.transcript}”</span>}
                  </li>
                ))}
              </ol>
            </details>
          )}

          <div className={`mt-4 flex-col gap-4 ${goingIn ? "hidden" : "flex"}`}>
            {creation.name.heard && !name && creation.status !== "confirmed" && (
              <NameCheck
                heard={creation.name.heard}
                busy={busy === "name" || busy === "suggest"}
                onConfirm={(n) => run("name", () => creations.name(did, id, n))}
                onMeet={quick ? suggest : undefined}
              />
            )}

            {quick && creation.name.heard && !name ? null : creation.status === "confirmed" ? (
              inviteCode &&
              creation.character && <TakeSeat did={did} name={name ?? "them"} code={inviteCode} characterId={creation.character} onSeated={onSeated} />
            ) : creation.status === "ready" ? (
              creation.card ? (
                <RevealCard
                  view={view}
                  busy={busy}
                  keep={`Go in as ${name}`}
                  onChange={(attribute, value) =>
                    run("change", async () => {
                      await creations.pick(did, id, attribute, value);
                      return creations.propose(did, id);
                    })
                  }
                  onRevise={(line) => run("revise", () => creations.revise(did, id, line))}
                  onConfirm={(abilities, increases) => run("confirm", async () => {
                    const kept = await creations.confirm(did, id, abilities, increases);
                    // Their friends are in there. If this fails they're kept, and TakeSeat tries again.
                    if (inviteCode && kept.creation.character) onSeated((await joinCampaignApi(inviteCode, did, kept.creation.character)).campaignId);
                    return kept;
                  })}
                />
              ) : name ? (
                <Sheet>
                  <h2 className="type-h2">So that's who you are.</h2>
                  <p className="type-muted">Have a look at {name} before you go in, and change anything that's off.</p>
                  <Button look="candle" className="self-start" disabled={busy === "propose"} onClick={() => run("propose", () => creations.propose(did, id))}>
                    {busy === "propose" ? "Writing their card…" : `Meet ${name}`}
                  </Button>
                </Sheet>
              ) : (
                <p className="type-muted text-on">One last thing: confirm their name above.</p>
              )
            ) : voiceStep === "ask" ? (
              <AskForVoice name={name ?? "them"} voice={voice} onNotNow={() => setNotNow(true)} />
            ) : view.next.kind === "pick" ? (
              <QuestionSheet
                key="pick"
                asked={{ text: last?.question ?? "", options: view.next.candidates.map((value) => ({ value, label: optionLabel(picking!, value) })) }}
                busy={busy === "pick"}
                onPick={(value) => void run("pick", () => creations.pick(did, id, picking!, value))}
              />
            ) : listening && !asking && !stopped && replacing !== answeredAt ? (
              <Sheet>
                {last?.reply?.transcript && !impression && (
                  <>
                    <p className="type-meta">You said</p>
                    <p className="type-muted wrap-anywhere text-ink">“{last.reply.transcript}”</p>
                  </>
                )}
                <p role="status" className="type-muted flex items-center gap-2.5">
                  <Dot tone={color.inkDim} />
                  {troubled === answeredAt
                    ? "Your answer is saved, but we're having trouble reading it. We'll keep trying."
                    : slow === answeredAt
                      ? "This is taking longer than usual. Your answer is saved, so you can leave and come back."
                      : last?.reply?.transcript
                        ? "Working out what to ask you next."
                        : "Listening to your answer. This can take a moment."}
                </p>
                {!last?.reply?.transcript && (slow === answeredAt || troubled === answeredAt) && (
                  <Button className="self-start" onClick={() => setReplacing(answeredAt ?? null)}>
                    Answer again instead
                  </Button>
                )}
              </Sheet>
            ) : last && (asking || !last.reply || unheard || (listening && !last.reply.transcript)) ? (
              <QuestionSheet
                // A fresh recorder and text box for every question, and for every try at one.
                // The same one before it has a voice as after, so an answer they've begun is kept.
                key={asking ? `${creation.turns.length + 1}-` : `${creation.turns.length}-${answeredAt ?? ""}`}
                asked={askedByNarrator(asking ?? last)}
                note={unheard ? "We couldn't make out that recording. Try again, or type it." : undefined}
                voicing={Boolean(asking)}
                hear={() => creations.questionAudio(did, id, creation.turns.length - 1)}
                busy={busy !== null}
                onPick={(value) => void run("pick", () => creations.pick(did, id, (asking ?? last).attribute!, value))}
                answer={{
                  typing: { ink, ready: unheard, hint: voiceStep === "growing" ? "Typed answers count for who they are, but not for your voice." : undefined },
                  onSend: (answer) => run("answer", () => creations.answer(did, id, answer)),
                }}
              />
            ) : (
              <Sheet>
                <p className="type-muted">We couldn't get the next question.</p>
                <Button
                  className="self-start"
                  disabled={busy !== null}
                  onClick={() => {
                    setTroubled(null);
                    void run("advance", () => creations.advance(did, id));
                  }}
                >
                  Try again
                </Button>
              </Sheet>
            )}

            {quick && name && (
              <Button look="quietWoods" className="-ml-2.5 self-start" disabled={busy !== null} onClick={() => suggest(name)}>
                {busy === "suggest" ? "Working out who you are…" : `That's enough. Meet ${name}`}
              </Button>
            )}

            {error && (
              <Notice tone="bad" sheet>
                {error}
              </Notice>
            )}
          </div>

        </>
      )}

      {creation.status !== "confirmed" && creation.turns.some((t) => t.reply) && (
        <StartOver did={did} id={id} name={name ?? "this character"} disabled={busy !== null} onStartedOver={onStartedOver} onGone={onBack} />
      )}
    </Page>
  );
}

/** The first thing the voice says once it can see them: their own words, and what it makes of them. */
function Impression({ impression: { quote, trait }, busy, onRefuse }: { impression: FirstImpression; busy: boolean; onRefuse: (attribute: CreationAttribute) => void }) {
  return (
    <Sheet className="mt-3.5 gap-2.5">
      <p className="type-meta">You said</p>
      <p className="type-muted wrap-anywhere text-ink">“{quote}”</p>
      {trait ? (
        <>
          <p className="font-display text-wordmark leading-[1.3]">“{trait.line}”</p>
          <div className="flex flex-wrap items-center gap-3">
            <span className="type-muted">
              So far: <strong className="text-ink">{chipLabel(trait.attribute, trait.value)}</strong>
            </span>
            <Button look="tinyQuiet" disabled={busy} onClick={() => onRefuse(trait.attribute)}>
              That's not me
            </Button>
          </div>
        </>
      ) : (
        <p className="font-display text-wordmark leading-[1.3]">“I can't make you out yet. That's all right. Neither can you.”</p>
      )}
    </Sheet>
  );
}

/** A way out of a character that isn't working, asked twice because it can't be undone. */
function StartOver({
  did,
  id,
  name,
  disabled,
  onStartedOver,
  onGone,
}: {
  did: string;
  id: string;
  name: string;
  disabled: boolean;
  onStartedOver: (id: string) => void;
  onGone: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave(step: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await step();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  const again = () =>
    leave(async () => {
      // The new one first: if that fails, they still have this one.
      const next = await creations.start(did);
      await creations.discard(did, id).catch(() => undefined);
      onStartedOver(next.id);
    });
  const remove = () =>
    leave(async () => {
      await creations.discard(did, id);
      onGone();
    });

  if (!asking) {
    return (
      <Button look="quietWoods" className="mt-3 -ml-2.5" disabled={disabled} onClick={() => setAsking(true)}>
        Start over
      </Button>
    );
  }
  return (
    <Sheet className="mt-6 gap-3">
      <p>Throw away {name}? You can't get them back.</p>
      <div className="flex flex-wrap gap-3">
        <Button look="danger" disabled={busy || disabled} onClick={() => void again()}>
          {busy ? "One moment…" : "Start someone new"}
        </Button>
        <Button look="danger" disabled={busy || disabled} onClick={() => void remove()}>
          Just throw away
        </Button>
        <Button look="quiet" disabled={busy} onClick={() => setAsking(false)}>
          Keep going
        </Button>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
    </Sheet>
  );
}

/** What's settled so far, as the character takes shape. Shown, not hidden: the card is where it changes. */
function Settled({ creation }: { creation: CreationView["creation"] }) {
  const entries = Object.entries(creation.settled);
  if (!entries.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {entries.map(([attribute, s]) => (
        <span key={attribute} className="chip">
          {chipLabel(attribute as CreationAttribute, s!.value)}
        </span>
      ))}
    </div>
  );
}

/** A trait is one word ("bold"); species, class and background go by their names. */
function chipLabel(attribute: CreationAttribute, value: string): string {
  return isPersonality(attribute) ? value.replace(/_/g, " ") : optionLabel(attribute, value);
}

/** Names are never guessed: the player confirms what the narrator heard, or spells it right. */
function NameCheck({
  heard,
  busy,
  onConfirm,
  onMeet,
}: {
  heard: string;
  busy: boolean;
  onConfirm: (name: string) => void;
  /** They're on their way to friends, so they can meet who they've made now and skip the rest. */
  onMeet?: ((name: string) => void) | undefined;
}) {
  const [name, setName] = useState(heard.replace(/[.!?]+$/, ""));
  return (
    <Sheet>
      <Field label="Did we hear that right?">{(control) => <input {...control} value={name} onChange={(e) => setName(e.target.value)} className="field" />}</Field>
      {onMeet && <p className="type-muted">That's enough to be somebody. We'll suggest the rest, and you can change it.</p>}
      <div className="flex flex-wrap gap-3">
        {onMeet && (
          <Button look="candle" disabled={busy || !name.trim()} onClick={() => onMeet(name.trim())}>
            {busy ? "Working out who you are…" : `Meet ${name.trim() || "them"}`}
          </Button>
        )}
        <Button look={onMeet ? "quiet" : "secondary"} disabled={busy || !name.trim()} onClick={() => onConfirm(name.trim())}>
          {onMeet ? "Answer more first" : busy ? "Saving…" : "That's their name"}
        </Button>
      </div>
    </Sheet>
  );
}

/**
 * Asked on the walk, once there's a name to ask about, so everything said out
 * loud from here on is worth saying. Consent is literal (docs/brand.md): what
 * happens to a recording is in plain words, and nothing is cloned without a yes.
 */
function AskForVoice({ name, voice, onNotNow }: { name: string; voice: Voice; onNotNow: () => void }) {
  return (
    <Sheet>
      <h2 className="type-h2">Should {name} sound like you?</h2>
      <p className="type-muted">
        Your answers can do two jobs: they tell us who {name} is, and they can teach {name} your voice for the episodes. If you say yes, we send the answers
        you record to ElevenLabs, which builds a voice clone from them. You can delete it whenever you like.
      </p>
      <details>
        <summary className="type-muted cursor-pointer">Exactly what it takes</summary>
        <div className="mt-3">
          <ConsentTerms />
        </div>
      </details>
      <div className="flex flex-wrap gap-3">
        <Button look="candle" disabled={voice.busy} onClick={() => void voice.startClone()}>
          {voice.busy ? "Saving…" : "Yes, clone my voice"}
        </Button>
        <Button look="quiet" disabled={voice.busy} onClick={onNotNow}>
          Not now
        </Button>
      </div>
      {voice.error && <Notice tone="bad">{voice.error}</Notice>}
    </Sheet>
  );
}

/** They made it: a character, in the room where every campaign starts, with their sheet to read. */
function InTheTavern({
  did,
  id,
  creation,
  hue,
  voice,
  voiceStep,
}: {
  did: string;
  id: string;
  creation: Creation;
  hue: number;
  voice: Voice;
  voiceStep: WalkVoice;
}) {
  const name = creation.name.confirmed ?? "They";
  const [asking, setAsking] = useState(false);
  const mayHost = useMayHost();
  const consented = Boolean(voice.profile?.consent);
  const voiceUnknown = voice.loading || voice.loadFailed;
  return (
    <Page className="pt-0">
      <Backdrop />
      <div className="-mx-6">
        <PlaceScene template="tavern" characters={[{ id, name, hue, isMe: true, look: lookOf(id) }]} markers={[]} onPick={() => undefined} />
      </div>
      <h1 className="type-h1 my-2">{name} is in.</h1>
      <p className="type-lede mb-5">
        This is {placeTemplate("tavern").name}, where every campaign starts. When a DM sends you an invite, open it and bring {name}.
      </p>
      {asking && !consented ? (
        <AskForVoice name={name} voice={voice} onNotNow={() => setAsking(false)} />
      ) : (
        <div className="flex flex-wrap gap-3">
          {!consented && !voiceUnknown && (
            <Button look="candle" onClick={() => setAsking(true)}>
              Set up my voice
            </Button>
          )}
          {mayHost ? (
            <>
              <Button look={consented || voiceUnknown ? "candle" : "secondary"} href={path.create}>
                {lines.host}
              </Button>
              <Button look="quiet" href={path.home}>
                Not now
              </Button>
            </>
          ) : (
            <Button look={consented || voiceUnknown ? "candle" : "secondary"} href={path.home}>
              Look around
            </Button>
          )}
        </div>
      )}
      <VoiceNews name={name} voice={voice} step={voiceStep} />
      <OwnSheet did={did} name={name} creation={creation} />
    </Page>
  );
}

/** What came of the voice they gave on the way here. */
function VoiceNews({ name, voice, step }: { name: string; voice: Voice; step: WalkVoice }) {
  if (step === "none") return null;
  if (step === "build" && voice.error && !voice.busy) {
    return (
      <div role="alert" className="mt-3.5 flex flex-wrap gap-3">
        <span className="type-muted">We couldn't build your voice.</span>
        <Button look="paper" onClick={() => void voice.trainIvc()}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <p role="status" className="type-muted mt-3.5 flex items-center gap-2.5">
      <Dot tone={step === "built" ? color.moss : color.chalkDim} />
      {step === "built"
        ? `Your voice is ready. ${name} will sound like you in the episodes.`
        : step === "build"
          ? "Building your voice from what you said on the way here."
          : "We need to hear a bit more of you. Your first recorded answer in a campaign finishes your voice."}
    </p>
  );
}

/** The sheet they kept, to read. */
function OwnSheet({ did, name, creation }: { did: string; name: string; creation: Creation }) {
  const [sheet, setSheet] = useState<CharacterSheet | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const characterId = creation.character;
  useEffect(() => {
    let cancelled = false;
    fetchMyCharacters(did).then(
      (mine) => {
        if (cancelled) return;
        const found = mine.find((c) => c.id === characterId)?.sheet ?? null;
        setSheet(found);
        setFailed(!found);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [did, characterId, attempt]);

  const card = creation.card;
  return (
    <section aria-label={`${name}'s character sheet`} className="mt-7">
      {failed ? (
        <LoadFailed what={`${name}'s sheet`} onRetry={() => setAttempt((n) => n + 1)} />
      ) : !sheet ? (
        <p className="type-muted">Getting {name}'s sheet…</p>
      ) : (
        <Sheet>
          <h2 className="type-h2">{name}'s character sheet</h2>
          {card && (
            <>
              <p className="font-display text-name leading-[1.3]">{card.concept}</p>
              <SheetLines title="Quirks" lines={card.quirks} />
              <SheetLines title="What drives them" lines={card.drives} />
            </>
          )}
          <SheetNumbers played={playOwnSheet(sheet)} species={sheet.species} background={sheet.background} />
        </Sheet>
      )}
    </section>
  );
}

function SheetLines({ title, lines }: { title: string; lines: string[] }) {
  return (
    <Section title={title}>
      {lines.map((line) => (
        <span key={line} className="text-body">
          {line}
        </span>
      ))}
    </Section>
  );
}

/** Made for a table: the tavern they go into is their DM's. */
function TakeSeat({
  did,
  name,
  code,
  characterId,
  onSeated,
}: {
  did: string;
  name: string;
  code: string;
  characterId: string;
  onSeated: (campaignId: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function sit() {
    setBusy(true);
    setError(null);
    try {
      onSeated((await joinCampaignApi(code, did, characterId)).campaignId);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Sheet>
      <h2 className="type-h2">This is the place.</h2>
      <p className="type-muted">{name} is yours to keep. Go in, and you've joined your DM's campaign.</p>
      <Button look="candle" className="self-start" disabled={busy} onClick={sit}>
        {busy ? "Going in…" : `Go in as ${name}`}
      </Button>
      {error && <Notice tone="bad">{error}</Notice>}
    </Sheet>
  );
}
