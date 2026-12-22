import { color, font, placeScene, scene, shadow, shape, texture, voice, voiceColor, walkScene } from "@bardcast/brand";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Pose } from "../components/place/Figure.js";
import { campaign, party, speakerColor } from "../fixtures/gawain.js";
import { useReducedMotion } from "../motion.js";
import { CrookedCard, Die, EpisodeWave, HexKey, Logo, PlayGlyph, styles, Waveform } from "../ui.js";
import { Fire } from "./landing/Fire.js";
import { beatAt, between, cardShown, clamp, clockOf, ease, planWalk, trailX, travelled, type Beat } from "./landing/path.js";
import { CHOICES, EPISODE, lineAt, type Choice } from "./landing/story.js";
import { useClip, type Clip } from "./landing/useClip.js";
import { landmarkAt, Landmark, Milestone, Mist, VoiceSmoke, Woods, type Ground } from "./landing/World.js";

/**
 * The public home page: a party gets up from the fire and walks up the trail,
 * and you hear them make the story as they go (docs/brand.md, "Home").
 *
 * Up is forward. Scrolling down the document walks the party up the trail: they
 * stay where they are on screen and the woods come down past them. They stand
 * still at each stop while its card is up. Every choice can be tapped to hear,
 * and tells itself in words if you just keep scrolling.
 *
 * The candle rule: `voice.cta` is the one lit action. It sits in the hero and at
 * the top of the trail, and rides in the bottom bar only while neither is up.
 */

const BAR = 72;
const START_HOUR = 20;
const END_HOUR = 44;
/** How far apart the party walks, where there's room. */
const FILE = 54;
/** Time to read an answer that has no recording, before the story moves on. */
const READ_MS = 2200;

const stopCount = CHOICES.length + 1;
const walk = planWalk(stopCount);
const FORK = CHOICES.findIndex((c) => c.landmark === "fork");

const HOURS: Array<readonly [number, number]> = [
  [0, START_HOUR],
  ...walk.stops.flatMap((s, i): Array<readonly [number, number]> => {
    const hour = CHOICES[i]?.hour ?? EPISODE.hour;
    return [
      [s.from, hour],
      [s.to, hour],
    ];
  }),
  [walk.end, END_HOUR],
];

/** Which of `placeScene.looks` each of them wears, where they sit by the fire, and where they stand at the top. */
const CAST: Record<string, { look: number; seat: [number, number]; row: [number, number] }> = {
  gawain: { look: 0, seat: [-95, -80], row: [-125, 48] },
  ysolde: { look: 1, seat: [-111, 12], row: [-61, 20] },
  cadoc: { look: 5, seat: [111, 12], row: [61, 20] },
  morwen: { look: 4, seat: [97, -80], row: [125, 48] },
};
const byId = (id: string) => party.find((p) => p.id === id)!;

/** The window, held still while a phone's address bar comes and goes. */
function useViewport(): { vw: number; vh: number } {
  const [size, setSize] = useState(() => ({ vw: innerWidth, vh: innerHeight }));
  useEffect(() => {
    const onResize = () => setSize((s) => (s.vw === innerWidth && Math.abs(s.vh - innerHeight) < 120 ? s : { vw: innerWidth, vh: innerHeight }));
    addEventListener("resize", onResize);
    return () => removeEventListener("resize", onResize);
  }, []);
  return size;
}

/** Scroll position, whether the party is on the move, and which way they're facing. */
function useScroll(onScroll: (scroll: number) => void) {
  const [state, setState] = useState(() => ({ scroll: clamp(scrollY, 0, walk.end), moving: false, up: true }));
  const report = useRef(onScroll);
  useEffect(() => {
    report.current = onScroll;
  });
  useEffect(() => {
    let raf = 0;
    let rest: number | undefined;
    const update = () => {
      raf = 0;
      const scroll = clamp(scrollY, 0, walk.end);
      setState((s) => (s.scroll === scroll ? s : { scroll, moving: true, up: scroll > s.scroll }));
      report.current(scroll);
      window.clearTimeout(rest);
      rest = window.setTimeout(() => setState((s) => ({ ...s, moving: false })), 160);
    };
    const listen = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    addEventListener("scroll", listen, { passive: true });
    return () => {
      removeEventListener("scroll", listen);
      cancelAnimationFrame(raf);
      window.clearTimeout(rest);
    };
  }, []);
  return state;
}

/** 0 to 1 as Gawain gets up and starts along the trail, to show there's somewhere to go. */
function useFirstSteps(still: boolean): number {
  const [k, setK] = useState(0);
  useEffect(() => {
    if (still) return;
    let raf = 0;
    const timer = window.setTimeout(() => {
      const start = performance.now();
      raf = requestAnimationFrame(function step(t) {
        const next = clamp((t - start) / 1700);
        setK(next);
        if (next < 1) raf = requestAnimationFrame(step);
      });
    }, 900);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [still]);
  return still ? 1 : k;
}

/** The hero's height, so nobody walks up behind its button. */
function useHeight(): [(el: HTMLElement | null) => (() => void) | undefined, number] {
  const [height, setHeight] = useState(0);
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return undefined;
    const seen = new ResizeObserver(() => setHeight(el.offsetTop + el.offsetHeight));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, height];
}

export function Landing({ onOpenLogin, onRunGame, onOpenData }: { onOpenLogin: () => void; onRunGame: () => void; onOpenData: () => void }) {
  const still = useReducedMotion();
  const { vw, vh } = useViewport();
  const firstSteps = useFirstSteps(still);
  const [heroRef, heroBottom] = useHeight();

  // How much of each choice has been told. It only goes forward: nobody has to hear a thing twice.
  const [told, setTold] = useState<Beat[]>(() => CHOICES.map((_, i) => beatAt(walk.stops[i]!, scrollY)));
  const tell = useCallback((i: number, beat: Beat) => setTold((t) => (t[i]! >= beat ? t : t.map((b, j) => (j === i ? beat : b)))), []);

  const clip = useClip((src) => {
    const i = CHOICES.findIndex((c) => c.audio === src);
    if (i >= 0) tell(i, 2);
  });
  const { scroll, moving, up } = useScroll((s) => {
    CHOICES.forEach((c, i) => {
      if (c.audio && clip.playing === c.audio) return;
      const beat = beatAt(walk.stops[i]!, s);
      if (beat) tell(i, beat);
    });
    // Walking away from a stop leaves its sound behind.
    if (clip.playing && !walk.stops.some((stop) => cardShown(stop, s) > 0)) clip.stop();
  });

  const reading = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(reading.current), []);
  const answer = (i: number) => {
    const { audio } = CHOICES[i]!;
    tell(i, 1);
    if (audio) return clip.toggle(audio);
    window.clearTimeout(reading.current);
    reading.current = window.setTimeout(() => tell(i, 2), READ_MS);
  };

  const wide = vw >= 900;
  /** A phone on its side: no room for the party and the words at once. */
  const short = vh < 560;
  const lead = clamp(Math.round(vh * 0.61), 474, 600);
  const ground = useMemo<Ground>(() => ({ walk, half: Math.min(980, Math.ceil(vw / 2) + 30), height: vh, lead, fireY: Math.max(vh - 172, 440), wide }), [vw, vh, lead, wide]);

  const T = travelled(walk, scroll);
  const heroShown = 1 - clamp(scroll / 120);
  const endShown = clamp((scroll - walk.end + 180) / 140);
  const barCandle = heroShown === 0 && endShown === 0;
  const hour = between(HOURS, scroll);
  const dawn = clamp(1 - Math.abs(hour - 31.5) / 6) * 0.34;

  const at = walk.stops.findIndex((s) => scroll >= s.from && scroll <= s.to);
  const speaking = speakerNow(at, told, clip);

  // Tabbing to something further along walks there, so the keyboard never lands on what can't be seen.
  const goTo = (to: number, shown: number) => () => {
    if (shown < 0.5) scrollTo({ top: to });
  };

  return (
    <>
      {/* Gives the document its scroll height; everything seen is fixed. */}
      <div style={{ height: vh + walk.end, background: walkScene.ground }} />

      <div style={{ position: "fixed", inset: 0, overflow: "hidden", background: walkScene.ground, color: color.chalk, fontFamily: font.ui }}>
        <div aria-hidden style={{ position: "absolute", inset: 0, transform: `translate3d(0,${T.toFixed(1)}px,0)`, willChange: "transform" }}>
          <Woods ground={ground} fork={FORK} taken={told[FORK] === 2} />
          <VoiceSmoke ground={ground} lane={-0.35} tint={scene.smokeBone} from={lead - ground.fireY + 90} heard />
          {CHOICES.map((c, i) => (
            <VoiceSmoke key={c.who} ground={ground} lane={[-1, 1, 0.35][i % 3]!} tint={scene.smoke(byId(c.who).hue)} from={walk.stops[i]!.up + 10} heard={told[i]! > 0} />
          ))}
          <Mist ground={ground} />
          {walk.stops.map((s, i) => {
            const { x, y } = landmarkAt(ground, i);
            return (
              <Standing key={s.up} x={x} y={y}>
                {CHOICES[i] ? <Landmark kind={CHOICES[i].landmark} done={told[i] === 2} /> : <Milestone />}
              </Standing>
            );
          })}
          {T < vh && (
            <div style={{ position: "absolute", left: "50%", top: ground.fireY - 150, width: 164, height: 180, transform: "translateX(-50%)" }}>
              <Fire motion={!still} />
            </div>
          )}
        </div>
        <div aria-hidden style={{ position: "absolute", inset: 0, background: walkScene.dawn, opacity: dawn, pointerEvents: "none" }} />

        {!(short && endShown > 0) && <Party ground={ground} scroll={scroll} T={T} firstSteps={firstSteps} heroBottom={heroBottom} walking={moving && at < 0 && !still} up={up} standing={at >= 0} speaking={speaking} rowY={Math.min(lead, vh - BAR - 165)} />}

        <section ref={heroRef} onFocus={goTo(0, heroShown)} style={{ ...column, top: "clamp(44px,8vh,80px)", gap: 14, opacity: heroShown, pointerEvents: heroShown > 0 ? "auto" : "none" }}>
          <h1 style={{ ...styles.h1, fontSize: "clamp(38px,5vw,56px)", lineHeight: 1.05, margin: 0, maxWidth: 480, textWrap: "balance", textShadow: shadow.text }}>{voice.tagline}</h1>
          <p style={{ ...lede, maxWidth: 460 }}>An actual-play podcast starring you and your friends. The DM asks, you answer out loud, and it becomes the next episode.</p>
          <button style={{ ...styles.candle, flex: "none", padding: "0 40px" }} onClick={onOpenLogin}>
            {voice.cta}
          </button>
        </section>

        <ol aria-label="How a story gets made" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {walk.stops.map((stop, i) => {
            const shown = cardShown(stop, scroll);
            const choice = CHOICES[i];
            return (
              <StopCard key={stop.up} shown={shown} leaving={scroll > stop.to} tilt={i % 2 ? 1.1 : -1.2} wide={wide} vh={vh} onFocus={goTo((stop.from + stop.to) / 2, shown)}>
                {choice ? <ChoiceStory choice={choice} beat={told[i]!} playing={clip.playing === choice.audio && !!choice.audio} onAnswer={() => answer(i)} /> : <EpisodeStory clip={clip} />}
              </StopCard>
            );
          })}
        </ol>

        <section onFocus={goTo(walk.end, endShown)} style={{ ...column, top: short ? 0 : "clamp(40px,8vh,80px)", ...(short ? { bottom: BAR, padding: "20px 0", overflowY: "auto" } : {}), gap: 14, opacity: endShown, pointerEvents: endShown > 0 ? "auto" : "none" }}>
          <h2 style={{ ...styles.h1, fontSize: "clamp(34px,4.4vw,48px)", margin: 0, maxWidth: short ? undefined : 440, textWrap: "balance", textShadow: shadow.text }}>There's a place next to Gawain</h2>
          <p style={{ ...lede, maxWidth: 340 }}>Bring a character you love, or just a name and a bad idea.</p>
          <button style={{ ...styles.candle, flex: "none", padding: "0 40px" }} onClick={onOpenLogin}>
            {voice.cta}
          </button>
          <button style={{ ...styles.compact, flex: "none" }} onClick={onRunGame}>
            Run a game for your friends
          </button>
          {short && <Ownership onOpenData={onOpenData} />}
        </section>
        {!short && (
          <section onFocus={goTo(walk.end, endShown)} style={{ ...column, bottom: BAR + 8, opacity: endShown, pointerEvents: endShown > 0 ? "auto" : "none" }}>
            <Ownership onOpenData={onOpenData} />
          </section>
        )}

        {/* The clock, so you know where in the night you are. */}
        <div aria-hidden style={{ ...styles.chip, display: short ? "none" : undefined, position: "absolute", top: 12, right: 14, padding: "5px 10px", fontFamily: font.mono, background: color.felt }}>
          {clockOf(hour)}
        </div>

        <nav style={{ position: "absolute", left: 0, right: 0, bottom: 0, background: color.felt, padding: "0 16px env(safe-area-inset-bottom)" }}>
          <div style={{ maxWidth: 760, height: BAR, margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <Logo />
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <button style={{ ...styles.quiet, color: color.chalk, padding: "0 12px" }} onClick={onOpenLogin}>
                Sign in
              </button>
              {barCandle && (
                <button style={{ ...styles.candle, height: 44, padding: "0 20px", fontSize: 15, clipPath: shape.bevel(13) }} onClick={onOpenLogin}>
                  {voice.cta}
                </button>
              )}
            </span>
          </div>
        </nav>
      </div>
    </>
  );
}

function Ownership({ onOpenData }: { onOpenData: () => void }) {
  return (
    <>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.4, maxWidth: 360, textShadow: shadow.text }}>Your character lives in your own account. We only clone your voice if you say yes.</p>
      <button style={{ ...styles.quiet, flex: "none", color: color.chalk, textDecoration: "underline", textUnderlineOffset: 3 }} onClick={onOpenData}>
        See what's yours and what's shared
      </button>
    </>
  );
}

const column: CSSProperties = { position: "absolute", left: 24, right: 24, display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" };
const lede: CSSProperties = { ...styles.lede, lineHeight: 1.4, color: color.chalk, textShadow: shadow.text };

/** Whose voice is being heard at the stop the party is at. */
function speakerNow(at: number, told: Beat[], clip: Clip): string | null {
  const choice = CHOICES[at];
  if (choice) return told[at] === 1 || (choice.audio && clip.playing === choice.audio) ? choice.who : null;
  if (at < 0 || !clip.playing) return null;
  return EPISODE.lines[lineAt(clip.time)]?.who ?? null;
}

/** Holds something drawn around its foot, `x` from the middle of the page. */
function Standing({ x, y, opacity, children }: { x: number; y: number; opacity?: number; children: ReactNode }) {
  return (
    <svg aria-hidden width={1} height={1} style={{ position: "absolute", left: "50%", top: 0, transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`, overflow: "visible", opacity, pointerEvents: "none" }}>
      {children}
    </svg>
  );
}

function Party({
  ground,
  scroll,
  T,
  firstSteps,
  heroBottom,
  walking,
  up,
  standing,
  speaking,
  rowY,
}: {
  ground: Ground;
  scroll: number;
  T: number;
  firstSteps: number;
  heroBottom: number;
  walking: boolean;
  up: boolean;
  standing: boolean;
  speaking: string | null;
  /** Where they line up at the top, clear of the words above and below. */
  rowY: number;
}) {
  const { lead, fireY } = ground;
  const file = clamp((ground.height - BAR - lead - 10) / (party.length - 1), 34, FILE);
  /** From their seats onto the trail, then from the trail into a row at the top. */
  const off = ease(clamp(scroll / 170));
  const row = ease(clamp((scroll - walk.end + 300) / 240));
  const mix = (a: number, b: number, k: number) => a + (b - a) * k;

  const people = party.map((p, i) => {
    const { look, seat, row: place } = CAST[p.id]!;
    let x = seat[0];
    let y = fireY + seat[1];
    let step = 0;
    // At the fire and at the top they face you; on the trail you see their backs.
    let back = off > 0 && row < 1 && !standing;
    if (i === 0) {
      const k = ease(firstSteps);
      x = mix(x, 0, k);
      y = mix(y, Math.min(fireY - 60, Math.max(fireY - 168, heroBottom + 70)), k);
      if (firstSteps > 0) back ||= off === 0;
      if (firstSteps < 1) step = Math.floor(firstSteps * 12);
    }
    const onTrail = lead + i * file;
    x = mix(mix(x, trailX(walk, T - i * file), off), place[0], row);
    y = mix(mix(y, onTrail, off), rowY + place[1], row);
    if (walking) {
      step = Math.floor(T / 13) + i;
      back = up;
    }
    return { p, look, x, y, step, back };
  });

  return (
    <>
      {people
        .sort((a, b) => a.y - b.y)
        .map(({ p, look, x, y, step, back }) => (
          <Standing key={p.id} x={x} y={y}>
            <Pose look={look} cloak={voiceColor(p.hue)} step={step} back={back} edge={speaking === p.id ? voiceColor(p.hue) : placeScene.cutout.party} edgeWidth={speaking === p.id ? 3.2 : 1.8} />
          </Standing>
        ))}
      {row > 0 && (
        <Standing x={0} y={rowY + 60} opacity={row}>
          <Pose look="ghost" edge={placeScene.cutout.me} edgeWidth={2.2} />
        </Standing>
      )}
    </>
  );
}

/** A sheet of vellum that comes up while the party stands at its stop. Always in the page, so it can be read without scrolling. */
function StopCard({ shown, leaving, tilt, wide, vh, onFocus, children }: { shown: number; leaving: boolean; tilt: number; wide: boolean; vh: number; onFocus: () => void; children: ReactNode }) {
  return (
    <li
      onFocus={onFocus}
      style={{
        position: "absolute",
        top: wide ? "max(56px,16vh)" : 54,
        ...(wide ? { right: "calc(50% + 120px)", width: "min(420px, calc(50vw - 150px))" } : { left: "max(20px, calc(50% - 210px))", right: "max(20px, calc(50% - 210px))" }),
        opacity: shown,
        transform: `translateY(${((1 - ease(shown)) * (leaving ? 26 : -26)).toFixed(1)}px)`,
        pointerEvents: shown > 0.5 ? "auto" : "none",
      }}
    >
      <CrookedCard
        tilt={tilt}
        paper={{ ...texture.vellum, boxShadow: shadow.sheet }}
        style={{ color: color.ink, boxSizing: "border-box", padding: "18px 20px 20px", maxHeight: vh - 54 - BAR - 12, overflowY: vh < 560 ? "auto" : undefined, display: "flex", flexDirection: "column", gap: 10 }}
      >
        {children}
      </CrookedCard>
    </li>
  );
}

const title: CSSProperties = { ...styles.h2, fontSize: 24, lineHeight: 1.15, margin: 0 };
const spoken: CSSProperties = { fontFamily: font.display, fontSize: "clamp(17px, 2.3vh, 19px)", lineHeight: 1.3, margin: 0, textWrap: "pretty" };
const plain: CSSProperties = { fontSize: 15, lineHeight: 1.4, margin: 0, color: color.inkDim, textWrap: "pretty" };

/** One choice in three beats: the DM asks, somebody answers, and it does something. */
function ChoiceStory({ choice, beat, playing, onAnswer }: { choice: Choice; beat: Beat; playing: boolean; onAnswer: () => void }) {
  const { shortName, hue, id } = byId(choice.who);
  const ink = voiceColor(hue, "vellum");
  return (
    <>
      <h2 style={title}>{choice.title}</h2>
      <p style={spoken}>{choice.asks}</p>
      {(beat === 0 || choice.audio) && (
        <button style={{ ...styles.compact, background: color.ink, color: color.vellum, alignSelf: "flex-start" }} onClick={onAnswer}>
          {playing ? "Stop" : choice.audio ? `Hear ${shortName}'s answer` : `See what ${shortName} says`}
        </button>
      )}
      <div aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {beat > 0 && (
          <div className="bc-told" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, fontWeight: 600, color: ink }}>
              {shortName}
              <Waveform seed={`walk-${id}`} bars={28} step={5} height={20} fill={ink} />
            </span>
            <p style={{ ...spoken, color: ink }}>“{choice.says}”</p>
          </div>
        )}
        {beat === 2 && (
          <div className="bc-told" style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {choice.roll && <Die {...choice.roll} rotate={-6} ground="vellum" />}
            <p style={{ fontSize: 16, lineHeight: 1.35, margin: 0 }}>{choice.then}</p>
          </div>
        )}
      </div>
      <p style={plain}>{choice.plainly}</p>
    </>
  );
}

/** The same choices, as the episode they became. */
function EpisodeStory({ clip }: { clip: Clip }) {
  const ink = speakerColor("vellum");
  const { audio, lines } = EPISODE;
  const playing = !!audio && clip.playing === audio;
  const now = playing ? lineAt(clip.time) : -1;
  return (
    <>
      <h2 style={title}>{EPISODE.title}</h2>
      <p style={plain}>{EPISODE.body}</p>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {audio && (
          <HexKey size={52} background={color.ink} label={playing ? "Stop" : "Play a bit of the episode"} onClick={() => clip.toggle(audio)}>
            {playing ? <span style={{ width: 14, height: 14, background: color.vellum }} /> : <PlayGlyph size={52} fill={color.vellum} />}
          </HexKey>
        )}
        <EpisodeWave seed="ch1" bars={56} step={5} barWidth={3} height={34} segments={campaign.sample.segments} played={playing && clip.length ? clip.time / clip.length : 1} colorOf={ink} />
      </div>
      <p style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{campaign.sample.chapter}</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {lines.map((l, i) => (
          <p key={l.at} style={{ ...spoken, fontSize: 17, color: ink(l.who), opacity: playing && i !== now ? 0.45 : 1 }}>
            {l.line}
          </p>
        ))}
      </div>
    </>
  );
}
