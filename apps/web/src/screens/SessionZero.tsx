import { useReportMicrophone } from "@bardcast/app-kit";
import { useAudioRecorder } from "@antiphony/capture-kit";
import { color, font, shadow, texture, voiceColor } from "@bardcast/brand";
import { isPersonality, MAX_AUDIO_DURATION_MS, optionLabel, placeTemplate, type CreationAttribute, type CreationTurn } from "@bardcast/domain";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { joinCampaignApi } from "../api.js";
import { PlaceScene } from "../components/place/PlaceScene.js";
import { creations, type CreationView } from "../creations.js";
import { CrookedCard, Dot, HexKey, PlayGlyph, styles } from "../ui.js";
import { CreationWalk, lookOf } from "./CreationWalk.js";
import { stillToGo, walked } from "./creationWalk.js";
import { RevealCard } from "./RevealCard.js";

/** How often to check back while the narrator listens to an answer. */
const POLL_MS = 4000;
/** After this long, stop asking the player to just wait. */
const SLOW_MS = 25_000;
/** Matches Antiphony's 90-second audio post cap. */
const MAX_ANSWER_MS = MAX_AUDIO_DURATION_MS;
/** From keeping the character to being in the room: the steps to the door, and through it. */
const GOING_IN_MS = 1400;

/** Words over the woods. */
const overWoods: CSSProperties = { color: color.chalk, textShadow: shadow.text };

/**
 * Session zero (docs/character-creation.md): the narrator asks, the player
 * answers out loud (or types), one question at a time, until who they are is
 * settled. Then the card. All the while whoever they're making walks up to the
 * tavern (CreationWalk), and keeping the character takes them inside. It can
 * take as long as the player likes: everything is saved after each answer, and
 * this screen picks up wherever it was left.
 */
export function SessionZero({
  did,
  id,
  hue,
  voiceConsent,
  inviteCode,
  onBack,
  onStartedOver,
  onVoice,
  onRunGame,
  onHome,
  onSeated,
}: {
  did: string;
  id: string;
  /** The player's voice hue: their words are drawn in it. */
  hue: number;
  voiceConsent: boolean;
  /** Made for a table: once saved, they take their seat there. */
  inviteCode?: string | undefined;
  onBack: () => void;
  /** They threw this one away and began another. */
  onStartedOver: (id: string) => void;
  onVoice: () => void;
  onRunGame: () => void;
  onHome: () => void;
  onSeated: (campaignId: string) => void;
}) {
  const [view, setView] = useState<CreationView | null>(null);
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
    [did, id],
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
  }, [did, id]);

  const creation = view?.creation;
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
  // An answer is in but not read yet (transcribing, or the narrator thinking): check back.
  const listening = creation?.status === "talking" && Boolean(last?.reply) && !last?.reading && !unheard;
  const answeredAt = last?.reply?.at;
  // Which answer the checks are failing for, or have been slow for, or the player is replacing.
  const [troubled, setTroubled] = useState<string | null>(null);
  const [slow, setSlow] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const waiting = listening && busy === null;
  useEffect(() => {
    if (!waiting || !answeredAt) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    // One check at a time: moving on can take longer than POLL_MS, and two at
    // once would ask the next question twice.
    const check = async () => {
      try {
        const next = await creations.advance(did, id);
        if (stopped) return;
        setTroubled(null);
        setView(next);
      } catch {
        if (stopped) return;
        setTroubled(answeredAt);
      }
      timer = setTimeout(() => void check(), POLL_MS);
    };
    timer = setTimeout(() => void check(), POLL_MS);
    // Counted from when they answered, so coming back to an old one doesn't start the wait again.
    const waited = Date.now() - Date.parse(answeredAt);
    const slowTimer = setTimeout(() => setSlow(answeredAt), Math.max(0, SLOW_MS - waited));
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(slowTimer);
    };
  }, [waiting, answeredAt, did, id]);

  if (!view || !creation) {
    return (
      <div style={styles.page}>
        <BackLink onBack={onBack} />
        <p style={styles.muted}>{error ?? "Loading…"}</p>
      </div>
    );
  }

  const name = creation.name.confirmed;
  const ink = voiceColor(hue, "vellum");
  const done = creation.turns.filter((t) => t !== last);

  if (inside && !inviteCode) {
    return <InTheTavern id={id} name={name ?? "They"} hue={hue} voiceConsent={voiceConsent} onVoice={onVoice} onRunGame={onRunGame} onHome={onHome} />;
  }

  return (
    <div style={{ ...styles.page, paddingTop: 8, paddingBottom: 170 }}>
      <CreationWalk id={id} creation={creation} hue={hue} entering={goingIn} />
      <BackLink onBack={onBack} />
      <h1 style={{ ...styles.h1, ...overWoods, marginBottom: 4 }}>{name ?? "Someone new"}</h1>
      <p role="status" style={{ ...styles.muted, ...overWoods, margin: "0 0 8px" }}>
        {goingIn ? "In they go." : stillToGo(walked(creation))}
      </p>
      <Settled creation={creation} />

      {done.length > 0 && creation.status === "talking" && (
        <details style={{ ...styles.card, padding: "10px 14px", marginTop: 14 }}>
          <summary style={{ ...styles.meta, cursor: "pointer" }}>So far · {done.length} {done.length === 1 ? "answer" : "answers"}</summary>
          <ol style={{ listStyle: "none", padding: 0, margin: "12px 0 0", display: "flex", flexDirection: "column", gap: 14 }}>
            {done.map((t, i) => (
              <li key={i} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ ...styles.muted, fontSize: 14 }}>{t.question}</span>
                {t.reply?.transcript && <span style={{ fontSize: 15, color: voiceColor(hue) }}>“{t.reply.transcript}”</span>}
              </li>
            ))}
          </ol>
        </details>
      )}

      <div style={{ marginTop: 16, display: goingIn ? "none" : "flex", flexDirection: "column", gap: 16 }}>
        {creation.name.heard && !name && creation.status !== "confirmed" && (
          <NameCheck heard={creation.name.heard} busy={busy === "name"} onConfirm={(n) => run("name", () => creations.name(did, id, n))} />
        )}

        {creation.status === "confirmed" ? (
          inviteCode &&
          creation.character && <TakeSeat did={did} name={name ?? "them"} code={inviteCode} characterId={creation.character} onSeated={onSeated} />
        ) : creation.status === "ready" ? (
          creation.card ? (
            <RevealCard
              view={view}
              busy={busy}
              keep={inviteCode ? `Keep ${name}` : `Go in as ${name}`}
              onRevise={(line) => run("revise", () => creations.revise(did, id, line))}
              onConfirm={(abilities, increases) => run("confirm", () => creations.confirm(did, id, abilities, increases))}
            />
          ) : name ? (
            <Sheet>
              <h2 style={{ ...styles.h2, margin: 0 }}>So that's who you are.</h2>
              <p style={onVellum.muted}>Have a look at {name} before you go in, and change anything that's off.</p>
              <button style={{ ...styles.candle, alignSelf: "flex-start" }} disabled={busy === "propose"} onClick={() => run("propose", () => creations.propose(did, id))}>
                {busy === "propose" ? "Writing their card…" : `Meet ${name}`}
              </button>
            </Sheet>
          ) : (
            <p style={{ ...styles.muted, ...overWoods }}>One last thing: confirm their name above.</p>
          )
        ) : view.next.kind === "pick" ? (
          <Pick
            question={last?.question ?? ""}
            attribute={view.next.attribute}
            candidates={view.next.candidates}
            busy={busy === "pick"}
            onPick={(value) => run("pick", () => creations.pick(did, id, view.next.kind === "pick" ? view.next.attribute : "", value))}
          />
        ) : listening && replacing !== answeredAt ? (
          <Sheet>
            <p style={{ ...onVellum.muted, display: "flex", alignItems: "center", gap: 10 }}>
              <Dot tone={color.inkDim} />
              {troubled === answeredAt
                ? "Your answer is saved, but we're having trouble reading it. We'll keep trying."
                : slow === answeredAt
                  ? "This is taking longer than usual. Your answer is saved, so you can leave and come back."
                  : "Listening to your answer. This can take a moment."}
            </p>
            {!last?.reply?.transcript && (slow === answeredAt || troubled === answeredAt) && (
              <button style={{ ...styles.compact, alignSelf: "flex-start" }} onClick={() => setReplacing(answeredAt ?? null)}>
                Answer again instead
              </button>
            )}
          </Sheet>
        ) : last && (!last.reply || unheard || (listening && !last.reply.transcript)) ? (
          <Question
            // A fresh recorder and text box for every question, and for every try at one.
            key={`${creation.turns.length}-${answeredAt ?? ""}`}
            {...(unheard ? { note: "We couldn't make out that recording. Try again, or type it." } : {})}
            did={did}
            id={id}
            index={creation.turns.length - 1}
            turn={last}
            ink={ink}
            busy={busy === "answer"}
            onAnswer={(answer) => run("answer", () => creations.answer(did, id, answer))}
            onPick={(attribute, value) => run("pick", () => creations.pick(did, id, attribute, value))}
          />
        ) : (
          <Sheet>
            <p style={{ ...onVellum.muted }}>We couldn't get the next question.</p>
            <button style={{ ...styles.compact, alignSelf: "flex-start" }} onClick={() => run("advance", () => creations.advance(did, id))}>
              Try again
            </button>
          </Sheet>
        )}

        {error && <p role="alert" style={{ ...styles.card, ...styles.muted, color: color.hearthSoft, margin: 0 }}>{error}</p>}
      </div>

      {creation.status !== "confirmed" && creation.turns.some((t) => t.reply) && (
        <StartOver did={did} id={id} name={name ?? "this character"} disabled={busy !== null} onStartedOver={onStartedOver} onGone={onBack} />
      )}
    </div>
  );
}

function BackLink({ onBack }: { onBack: () => void }) {
  return (
    <button style={{ ...styles.back, ...overWoods, marginLeft: -10 }} onClick={onBack}>
      ‹ You
    </button>
  );
}

const onVellum = {
  muted: { ...styles.muted, color: color.inkDim, margin: 0 },
  quiet: { ...styles.quiet, color: color.inkDim },
  input: { ...styles.input, background: color.vellumRaised, color: color.ink, border: `1px solid ${color.vellumLine}` },
} satisfies Record<string, CSSProperties>;

/** What the narrator hands them along the way. */
function Sheet({ children }: { children: ReactNode }) {
  return (
    <article>
      <CrookedCard tilt={-0.8} paper={{ ...texture.vellum, boxShadow: shadow.sheet }} style={{ color: color.ink, padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
        {children}
      </CrookedCard>
    </article>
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
      <button style={{ ...styles.quiet, ...overWoods, marginTop: 12, marginLeft: -10 }} disabled={disabled} onClick={() => setAsking(true)}>
        Start over
      </button>
    );
  }
  return (
    <section style={{ ...styles.card, marginTop: 24, display: "flex", flexDirection: "column", gap: 12 }}>
      <p style={{ margin: 0 }}>Throw away {name}? You can't get them back.</p>
      <div style={styles.row}>
        <button style={styles.danger} disabled={busy || disabled} onClick={() => void again()}>
          {busy ? "One moment…" : "Start someone new"}
        </button>
        <button style={styles.danger} disabled={busy || disabled} onClick={() => void remove()}>
          Just throw away
        </button>
        <button style={styles.quiet} disabled={busy} onClick={() => setAsking(false)}>
          Keep going
        </button>
      </div>
      {error && <p style={{ ...styles.meta, color: color.hearthSoft, margin: 0 }}>{error}</p>}
    </section>
  );
}

/** What's settled so far, as the character takes shape. Shown, not hidden: the card is where it changes. */
function Settled({ creation }: { creation: CreationView["creation"] }) {
  const entries = Object.entries(creation.settled);
  if (!entries.length) return null;
  return (
    <div style={{ ...styles.row, gap: 6, marginTop: 6 }}>
      {entries.map(([attribute, s]) => (
        <span key={attribute} style={styles.chip}>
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

/** The narrator's question, a way to hear it, and the answer: spoken, or typed. */
function Question({
  did,
  id,
  index,
  turn,
  ink,
  busy,
  note,
  onAnswer,
  onPick,
}: {
  did: string;
  id: string;
  /** Why they're being asked again. */
  note?: string;
  index: number;
  turn: CreationTurn;
  ink: string;
  busy: boolean;
  onAnswer: (answer: { audio?: Blob; text?: string }) => void;
  onPick: (attribute: string, value: string) => void;
}) {
  const recorder = useAudioRecorder({ maxDurationMs: MAX_ANSWER_MS });
  useReportMicrophone(recorder);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [hearing, setHearing] = useState<"idle" | "loading" | "playing" | "none">("idle");
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => audio.current?.pause(), []);

  // The link is signed and short-lived, so it's fetched each time it's played.
  async function hear() {
    setHearing("loading");
    try {
      const url = await creations.questionAudio(did, id, index);
      audio.current?.pause();
      audio.current = new Audio(url);
      audio.current.onended = () => setHearing("idle");
      await audio.current.play();
      setHearing("playing");
    } catch {
      setHearing("none");
    }
  }

  const seconds = Math.floor(recorder.elapsedMs / 1000);
  const choose = turn.kind === "choose" && turn.attribute && turn.candidates?.length === 2;

  return (
    <Sheet>
      <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
        <HexKey size={44} background={color.ink} label="Hear the narrator ask" onClick={() => void hear()}>
          <PlayGlyph size={40} fill={color.vellum} />
        </HexKey>
        <p style={{ fontFamily: font.display, fontSize: 22, lineHeight: 1.3, margin: 0 }}>{turn.question}</p>
      </div>
      {note && <p style={{ ...onVellum.muted, color: color.hearth }}>{note}</p>}
      {hearing === "none" && <p style={{ ...styles.meta, color: color.inkDim, margin: 0 }}>There's no audio for this question yet.</p>}

      {choose && (
        <div style={{ ...styles.row }}>
          {turn.candidates!.map((value) => (
            <button key={value} style={styles.compact} onClick={() => onPick(turn.attribute!, value)}>
              {optionLabel(turn.attribute!, value)}
            </button>
          ))}
        </div>
      )}

      {typing ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            placeholder="Say it how they'd say it."
            style={{ ...onVellum.input, height: "auto", padding: 12, resize: "vertical", color: ink }}
          />
          <div style={styles.row}>
            <button style={styles.candle} disabled={busy || !text.trim()} onClick={() => onAnswer({ text })}>
              {busy ? "Sending…" : "Answer"}
            </button>
            <button style={onVellum.quiet} onClick={() => setTyping(false)}>
              Speak instead
            </button>
          </div>
        </div>
      ) : recorder.status === "recording" ? (
        <div style={styles.row}>
          <button style={{ ...styles.candle, background: color.hearth, color: color.chalk }} onClick={recorder.stop}>
            ■ Stop · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
          </button>
        </div>
      ) : recorder.status === "recorded" && recorder.recording ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <audio src={recorder.recording.previewUrl} controls style={{ width: "100%" }} />
          <div style={styles.row}>
            <button style={styles.candle} disabled={busy} onClick={() => onAnswer({ audio: recorder.recording!.blob })}>
              {busy ? "Sending…" : "Send answer"}
            </button>
            <button style={onVellum.quiet} disabled={busy} onClick={recorder.reset}>
              Record again
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={styles.row}>
            <button style={styles.candle} onClick={() => void recorder.start()}>
              ● Answer out loud
            </button>
            <button style={onVellum.quiet} onClick={() => setTyping(true)}>
              Type instead
            </button>
          </div>
          {recorder.status === "error" && (
            <p style={{ ...styles.meta, color: color.hearth, margin: 0 }}>
              {recorder.errorKind === "permission-denied"
                ? "Your browser said no to the microphone. Allow it in your settings, or type instead."
                : recorder.errorKind === "no-device"
                  ? "There's no microphone here. Type instead, or try on your phone."
                  : "The microphone wouldn't open. Type instead, or try again."}
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}

/** The narrator couldn't tell from the answers: the player picks, with a tap. */
function Pick({
  question,
  attribute,
  candidates,
  busy,
  onPick,
}: {
  question: string;
  attribute: CreationAttribute;
  candidates: [string, string];
  busy: boolean;
  onPick: (value: string) => void;
}) {
  return (
    <Sheet>
      <p style={{ fontFamily: font.display, fontSize: 22, lineHeight: 1.3, margin: 0 }}>{question}</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {candidates.map((value) => (
          <button key={value} style={{ ...styles.secondary, justifyContent: "flex-start" }} disabled={busy} onClick={() => onPick(value)}>
            {optionLabel(attribute, value)}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** Names are never guessed: the player confirms what the narrator heard, or spells it right. */
function NameCheck({ heard, busy, onConfirm }: { heard: string; busy: boolean; onConfirm: (name: string) => void }) {
  const [name, setName] = useState(heard.replace(/[.!?]+$/, ""));
  return (
    <Sheet>
      <label style={{ ...styles.label, color: color.inkDim }} htmlFor="character-name">
        Did we hear that right?
      </label>
      <input id="character-name" value={name} onChange={(e) => setName(e.target.value)} style={onVellum.input} />
      <div style={styles.row}>
        <button style={styles.compact} disabled={busy || !name.trim()} onClick={() => onConfirm(name.trim())}>
          {busy ? "Saving…" : "That's their name"}
        </button>
      </div>
    </Sheet>
  );
}

/** They made it: a character, in the room where every campaign starts. */
function InTheTavern({
  id,
  name,
  hue,
  voiceConsent,
  onVoice,
  onRunGame,
  onHome,
}: {
  id: string;
  name: string;
  hue: number;
  voiceConsent: boolean;
  onVoice: () => void;
  onRunGame: () => void;
  onHome: () => void;
}) {
  return (
    <div style={{ ...styles.page, paddingTop: 0 }}>
      <div style={{ margin: "0 -24px" }}>
        <PlaceScene template="tavern" characters={[{ id, name, hue, isMe: true, look: lookOf(id) }]} markers={[]} onPick={() => undefined} />
      </div>
      <h1 style={styles.h1}>{name} is in.</h1>
      <p style={{ ...styles.lede, marginBottom: 20 }}>
        This is {placeTemplate("tavern").name}, where every campaign starts. When a DM sends you an invite, open it and bring {name}.
      </p>
      <div style={styles.row}>
        {voiceConsent ? (
          <button style={styles.candle} onClick={onRunGame}>
            Run a game for your friends
          </button>
        ) : (
          <>
            <button style={styles.candle} onClick={onVoice}>
              Set up my voice
            </button>
            <button style={styles.secondary} onClick={onRunGame}>
              Run a game for your friends
            </button>
          </>
        )}
        <button style={styles.quiet} onClick={onHome}>
          Not now
        </button>
      </div>
      {!voiceConsent && <p style={{ ...styles.muted, marginTop: 14 }}>With your voice set up, {name} sounds like you in the episodes.</p>}
    </div>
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
      <h2 style={{ ...styles.h2, margin: 0 }}>This is the place.</h2>
      <p style={onVellum.muted}>{name} is yours to keep. Go in, and you've joined your DM's campaign.</p>
      <button style={{ ...styles.candle, alignSelf: "flex-start" }} disabled={busy} onClick={sit}>
        {busy ? "Going in…" : `Go in as ${name}`}
      </button>
      {error && <p style={{ ...styles.meta, color: color.hearth, margin: 0 }}>{error}</p>}
    </Sheet>
  );
}
