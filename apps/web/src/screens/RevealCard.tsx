import { color, font, shadow, shape, texture } from "@bardcast/brand";
import {
  ABILITY_SCORES,
  playOwnSheet,
  STANDARD_ARRAY,
  startingFeatures,
  startingKitFor,
  type AbilityScore,
  type AbilityScores,
  type BackgroundIncreases,
  type SrdClass,
} from "@bardcast/domain";
import { getBackground } from "@bardcast/srd";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { SheetNumbers } from "../components/SheetNumbers.js";
import type { CardLine, CreationView } from "../creations.js";
import { CrookedCard, styles } from "../ui.js";

/**
 * The review at the tavern door (docs/character-creation.md, "The reveal"):
 * two pages of vellum, who they are and then their character sheet. Every line
 * of the first has "not quite". On the second the player moves the scores (the
 * narrator only suggests) and picks the background's increases, watching hit
 * points, armor and attacks follow. It's the last place any of it can change.
 */
export function RevealCard({
  view,
  busy,
  keep,
  onRevise,
  onConfirm,
}: {
  view: CreationView;
  busy: string | null;
  /** What the button that saves them says. */
  keep: string;
  onRevise: (line: CardLine) => void;
  onConfirm: (abilities: AbilityScores, increases: BackgroundIncreases) => void;
}) {
  const { creation } = view;
  const card = creation.card!;
  const name = creation.name.confirmed ?? "They";
  const [side, setSide] = useState<"front" | "back">("front");
  const top = useRef<HTMLDivElement>(null);
  // Each page is read from its top, wherever the last one was left.
  function turnTo(next: "front" | "back") {
    setSide(next);
    top.current?.scrollIntoView();
  }

  const notQuite = (line: CardLine) => (
    <button
      style={{ background: "none", border: "none", padding: 0, fontFamily: font.ui, fontSize: 13, color: color.inkDim, cursor: "pointer", textDecoration: "underline", flex: "none" }}
      disabled={busy === "revise"}
      onClick={() => onRevise(line)}
    >
      not quite
    </button>
  );

  return (
    <div ref={top} style={{ display: "flex", flexDirection: "column", gap: 16, scrollMarginTop: 12 }}>
      <p style={{ ...styles.meta, color: color.chalk, textShadow: shadow.text, margin: 0 }}>{side === "front" ? "1 of 2 · Who they are" : "2 of 2 · Their character sheet"}</p>
      <CrookedCard tilt={-0.8} paper={texture.vellum} style={{ color: color.ink, padding: "28px 22px", display: "flex", flexDirection: "column", gap: 18 }}>
        {side === "front" ? (
          <>
            <div>
              <p style={styles.vellumEyebrow}>{name}</p>
              <Line action={notQuite({ field: "concept" })}>
                <span style={{ fontFamily: font.display, fontSize: 24, lineHeight: 1.25 }}>{card.concept}</span>
              </Line>
            </div>
            <Section title="Quirks">
              {card.quirks.map((q, i) => (
                <Line key={i} action={notQuite({ field: "quirk", index: i })}>
                  {q}
                </Line>
              ))}
            </Section>
            <Section title="What drives them">
              {card.drives.map((d, i) => (
                <Line key={i} action={notQuite({ field: "drive", index: i })}>
                  {d}
                </Line>
              ))}
            </Section>
            <figure style={{ margin: 0, background: color.vellumRaised, borderRadius: shape.radius.card, padding: "14px 16px" }}>
              <Line action={notQuite({ field: "quote" })}>
                <blockquote style={{ margin: 0, fontFamily: font.display, fontSize: 18, fontStyle: "italic" }}>“{card.quote}”</blockquote>
              </Line>
              <figcaption style={{ ...styles.vellumEyebrow, marginTop: 6 }}>in your own words</figcaption>
            </figure>
          </>
        ) : (
          <Back view={view} busy={busy === "confirm"} keep={keep} onConfirm={onConfirm} />
        )}
      </CrookedCard>
      <div style={styles.row}>
        {side === "front" ? (
          <button style={styles.candle} onClick={() => turnTo("back")}>
            Their character sheet
          </button>
        ) : (
          <button style={{ ...styles.quiet, color: color.chalk, textShadow: shadow.text }} onClick={() => turnTo("front")}>
            ‹ Back to their story
          </button>
        )}
      </div>
      {busy === "revise" && <p style={{ ...styles.meta, margin: 0 }}>Trying another way to put it…</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <p style={{ ...styles.vellumEyebrow, margin: 0 }}>{title}</p>
      {children}
    </section>
  );
}

function Line({ children, action }: { children: ReactNode; action: ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 12, alignItems: "baseline", justifyContent: "space-between", fontSize: 16, lineHeight: 1.45 }}>
      <div style={{ minWidth: 0 }}>{children}</div>
      {action}
    </div>
  );
}

/** The 5e backbone: what was settled, the scores the player places, the background's increases. */
function Back({
  view,
  busy,
  keep,
  onConfirm,
}: {
  view: CreationView;
  busy: boolean;
  keep: string;
  onConfirm: (abilities: AbilityScores, increases: BackgroundIncreases) => void;
}) {
  const { creation } = view;
  const name = creation.name.confirmed ?? "them";
  const cls = creation.settled.class?.value as SrdClass | undefined;
  const species = creation.settled.species?.value;
  const background = creation.settled.background?.value;
  const bg = background ? getBackground(background) : undefined;

  const [abilities, setAbilities] = useState<AbilityScores>(
    () =>
      creation.suggestedAbilities ??
      (Object.fromEntries(ABILITY_SCORES.map((a, i) => [a, STANDARD_ARRAY[i]])) as AbilityScores),
  );
  const [mode, setMode] = useState<"two-one" | "ones">("two-one");
  const [plusTwo, setPlusTwo] = useState<AbilityScore | undefined>(bg?.abilityScores[0] as AbilityScore | undefined);
  const [plusOne, setPlusOne] = useState<AbilityScore | undefined>(bg?.abilityScores[1] as AbilityScore | undefined);

  // Placing a value swaps it with whichever ability held it, so the array is always used once each.
  function place(ability: AbilityScore, value: number) {
    const holder = ABILITY_SCORES.find((a) => abilities[a] === value)!;
    setAbilities({ ...abilities, [holder]: abilities[ability], [ability]: value });
  }

  const increases = useMemo<BackgroundIncreases>(() => {
    if (!bg) return {};
    if (mode === "ones") return Object.fromEntries(bg.abilityScores.map((a) => [a, 1]));
    return plusTwo && plusOne && plusTwo !== plusOne ? { [plusTwo]: 2, [plusOne]: 1 } : {};
  }, [bg, mode, plusTwo, plusOne]);
  const ready = Object.keys(increases).length > 0;

  const select = { ...styles.input, height: 36, padding: "0 3px", background: color.vellumRaised, color: color.ink, border: `1px solid ${color.vellumLine}` };

  const played = useMemo(
    () =>
      cls &&
      playOwnSheet({
        class: cls,
        abilities: Object.fromEntries(ABILITY_SCORES.map((a) => [a, Math.min(20, abilities[a] + (increases[a] ?? 0))])) as AbilityScores,
        features: startingFeatures(cls, background),
        advancements: [],
        equipment: startingKitFor(cls, background, "start"),
      }),
    [cls, background, abilities, increases],
  );
  if (!played) return null;

  return (
    <>
      <SheetNumbers
        played={played}
        species={species}
        background={background}
        abilitiesNote={
          creation.suggestedAbilities
            ? "The narrator placed these from what you said. Move any you like: the rest of the sheet follows."
            : "Put each number where it suits them: the rest of the sheet follows."
        }
        score={(a) => (
          <select aria-label={`${a} score`} value={abilities[a]} onChange={(e) => place(a, Number(e.target.value))} style={select}>
            {STANDARD_ARRAY.map((v) => (
              <option key={v} value={v}>
                {v}
                {increases[a] ? ` +${increases[a]}` : ""}
              </option>
            ))}
          </select>
        )}
      >
      {bg && (
        <Section title={`What ${bg.name.toLowerCase()} years gave ${name}`}>
          <div style={{ display: "flex", gap: 16, fontSize: 15 }}>
            <label>
              <input type="radio" checked={mode === "two-one"} onChange={() => setMode("two-one")} /> +2 and +1
            </label>
            <label>
              <input type="radio" checked={mode === "ones"} onChange={() => setMode("ones")} /> +1 to all three
            </label>
          </div>
          {mode === "two-one" && (
            <div style={{ display: "flex", gap: 10 }}>
              <select aria-label="+2 to" value={plusTwo} onChange={(e) => setPlusTwo(e.target.value as AbilityScore)} style={select}>
                {bg.abilityScores.map((a) => (
                  <option key={a} value={a}>
                    +2 {a}
                  </option>
                ))}
              </select>
              <select aria-label="+1 to" value={plusOne} onChange={(e) => setPlusOne(e.target.value as AbilityScore)} style={select}>
                {bg.abilityScores.map((a) => (
                  <option key={a} value={a}>
                    +1 {a}
                  </option>
                ))}
              </select>
            </div>
          )}
          {mode === "two-one" && plusTwo === plusOne && <span style={{ fontSize: 13, color: color.inkDim }}>Pick two different ones.</span>}
        </Section>
      )}
      </SheetNumbers>

      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>These are set once {name} is kept, so change anything that's off now.</p>
      <button style={{ ...styles.candle, alignSelf: "flex-start" }} disabled={busy || !ready} onClick={() => onConfirm(abilities, increases)}>
        {busy ? "Saving…" : keep}
      </button>
    </>
  );
}
