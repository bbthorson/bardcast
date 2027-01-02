import { Button, Field, Section, Sheet } from "@bardcast/app-kit";
import { voice } from "@bardcast/brand";
import {
  ABILITY_SCORES,
  attributeOptions,
  optionLabel,
  playOwnSheet,
  REQUIRED_ATTRIBUTES,
  STANDARD_ARRAY,
  startingFeatures,
  startingKitFor,
  type AbilityScore,
  type AbilityScores,
  type BackgroundIncreases,
  type CardLine,
  type Creation,
  type CreationAttribute,
  type CreationView,
  type SrdClass,
} from "@bardcast/domain";
import { getBackground } from "@bardcast/srd";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { SheetNumbers } from "../components/SheetNumbers.js";

/**
 * The review at the tavern door (docs/character-creation.md, "The reveal"):
 * two pages of paper, who they are and then their character sheet. Every line
 * of the first has "not quite". On the second the player moves the scores (the
 * narrator only suggests) and picks the background's increases, watching hit
 * points, armor and attacks follow. It's the last place any of it can change.
 */
export function RevealCard({
  view,
  busy,
  keep,
  onRevise,
  onChange,
  onConfirm,
}: {
  view: CreationView;
  busy: string | null;
  /** What the button that saves them says. */
  keep: string;
  onRevise: (line: CardLine) => void;
  /** Something suggested isn't them: they're this instead, and the card's written again. */
  onChange: (attribute: CreationAttribute, value: string) => void;
  onConfirm: (abilities: AbilityScores, increases: BackgroundIncreases) => void;
}) {
  const { creation } = view;
  const card = creation.card!;
  const name = creation.name.confirmed ?? "They";
  /** Some of this is our guess, from someone who'd sooner be in there than answer more. They can go in from the first page. */
  const suggested = REQUIRED_ATTRIBUTES.some((a) => creation.settled[a]?.suggested);
  const [side, setSide] = useState<"front" | "back">("front");
  const top = useRef<HTMLDivElement>(null);
  // Each page is read from its top, wherever the last one was left.
  function turnTo(next: "front" | "back") {
    setSide(next);
    top.current?.scrollIntoView();
  }

  const notQuite = (line: CardLine) => (
    <Button
      look="link"
      className="flex-none text-note text-on-dim"
      disabled={busy === "revise"}
      onClick={() => onRevise(line)}
    >
      not quite
    </Button>
  );

  return (
    <div ref={top} className="flex scroll-mt-3 flex-col gap-4">
      <p className="type-meta text-on text-shadow-ground">{side === "front" ? "1 of 2 · Who they are" : "2 of 2 · Their character sheet"}</p>
      <Sheet className="gap-4.5 px-5.5 py-7">
        {side === "front" ? (
          <>
            <Section title={name}>
              <Line action={notQuite({ field: "concept" })}>
                <span className="font-display text-headline leading-tight">{card.concept}</span>
              </Line>
            </Section>
            {suggested && (
              <Section title="Our best guess: change what's off">
                {REQUIRED_ATTRIBUTES.map((a) => (
                  <Field key={a} label={KIND_OF[a]}>
                    {(control) => (
                      <select {...control} value={creation.settled[a]?.value} disabled={busy !== null} onChange={(e) => onChange(a, e.target.value)} className="field">
                        {Object.keys(attributeOptions(a)).map((value) => (
                          <option key={value} value={value}>
                            {optionLabel(a, value)}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                ))}
                {busy === "change" && (
                  <p role="status" className="type-small">
                    Working out who that makes them…
                  </p>
                )}
              </Section>
            )}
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
            <figure className="rounded-card bg-sheet-raised px-4 py-3.5">
              <Line action={notQuite({ field: "quote" })}>
                <blockquote className="font-display text-quote italic">“{card.quote}”</blockquote>
              </Line>
              <figcaption className="type-eyebrow mt-1.5">in your own words</figcaption>
            </figure>
            {suggested && (
              <>
                <p className="text-body">We've placed their scores too. These are set once {name} is kept, so change anything that's off now.</p>
                <p className="text-body">{voice.savingIsPublic}</p>
                <Button look="next" className="self-start" disabled={busy !== null} onClick={() => onConfirm(placed(creation), firstIncreases(creation))}>
                  {busy === "confirm" ? "Going in…" : keep}
                </Button>
              </>
            )}
          </>
        ) : (
          <Back view={view} busy={busy === "confirm"} keep={keep} onConfirm={onConfirm} />
        )}
      </Sheet>
      <div className="flex flex-wrap gap-3">
        {side === "front" ? (
          <Button look={suggested ? "quietGround" : "next"} onClick={() => turnTo("back")}>
            Their character sheet
          </Button>
        ) : (
          <Button look="quietGround" onClick={() => turnTo("front")}>
            ‹ Back to their story
          </Button>
        )}
      </div>
      {busy === "revise" && <p className="type-meta">Trying another way to put it…</p>}
    </div>
  );
}

const KIND_OF = { species: "Species", class: "Class", background: "What they did before" } as const;

/** The scores as the narrator suggests them. */
const placed = ({ suggestedAbilities }: Creation): AbilityScores =>
  suggestedAbilities ?? (Object.fromEntries(ABILITY_SCORES.map((a, i) => [a, STANDARD_ARRAY[i]])) as AbilityScores);

/** What their background raises, until they say otherwise. */
function firstIncreases({ settled }: Creation): BackgroundIncreases {
  const [two, one] = getBackground(settled.background?.value ?? "")?.abilityScores ?? [];
  return two && one ? { [two]: 2, [one]: 1 } : {};
}

function Line({ children, action }: { children: ReactNode; action: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-plain leading-[1.45]">
      <div className="min-w-0">{children}</div>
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

  const [abilities, setAbilities] = useState<AbilityScores>(() => placed(creation));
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

  const select = "field h-9 px-0.75";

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
          <select aria-label={`${a} score`} value={abilities[a]} onChange={(e) => place(a, Number(e.target.value))} className={select}>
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
          <div className="flex gap-4 text-button-small">
            <label>
              <input type="radio" checked={mode === "two-one"} onChange={() => setMode("two-one")} /> +2 and +1
            </label>
            <label>
              <input type="radio" checked={mode === "ones"} onChange={() => setMode("ones")} /> +1 to all three
            </label>
          </div>
          {mode === "two-one" && (
            <div className="flex gap-2.5">
              <select aria-label="+2 to" value={plusTwo} onChange={(e) => setPlusTwo(e.target.value as AbilityScore)} className={select}>
                {bg.abilityScores.map((a) => (
                  <option key={a} value={a}>
                    +2 {a}
                  </option>
                ))}
              </select>
              <select aria-label="+1 to" value={plusOne} onChange={(e) => setPlusOne(e.target.value as AbilityScore)} className={select}>
                {bg.abilityScores.map((a) => (
                  <option key={a} value={a}>
                    +1 {a}
                  </option>
                ))}
              </select>
            </div>
          )}
          {mode === "two-one" && plusTwo === plusOne && <span className="text-note text-sheet-words-dim">Pick two different ones.</span>}
        </Section>
      )}
      </SheetNumbers>

      <p className="text-body">These are set once {name} is kept, so change anything that's off now.</p>
      <p className="text-body">{voice.savingIsPublic}</p>
      <Button look="next" className="self-start" disabled={busy || !ready} onClick={() => onConfirm(abilities, increases)}>
        {busy ? "Saving…" : keep}
      </Button>
    </>
  );
}
