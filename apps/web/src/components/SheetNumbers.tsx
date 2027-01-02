import { Section } from "@bardcast/app-kit";
import { ABILITY_SCORES, optionLabel, type AbilityScore, type PlayedSeat } from "@bardcast/domain";
import { getFeat } from "@bardcast/srd";
import type { ReactNode } from "react";
import { SrdCredit } from "./SrdCredit.js";
import { AttacksAndGear } from "./AttacksAndGear.js";

const SHORT: Record<AbilityScore, string> = {
  strength: "STR",
  dexterity: "DEX",
  constitution: "CON",
  intelligence: "INT",
  wisdom: "WIS",
  charisma: "CHA",
};

const modifier = (score: number) => {
  const m = Math.floor((score - 10) / 2);
  return m >= 0 ? `+${m}` : String(m);
};

/**
 * The part of a character sheet you play with, on paper: the same at the
 * tavern door, where the scores can still move, and once they're inside.
 */
export function SheetNumbers({
  played,
  species,
  background,
  abilitiesNote,
  score,
  children,
}: {
  played: PlayedSeat;
  species?: string | undefined;
  background?: string | undefined;
  /** Said under the abilities heading. */
  abilitiesNote?: string | undefined;
  /** How each score is shown: a number, or a way to change it. */
  score?: (ability: AbilityScore) => ReactNode;
  /** Goes straight after the abilities. */
  children?: ReactNode;
}) {
  return (
    <>
      <div>
        <p className="type-eyebrow">Level {played.level}</p>
        <p className="mt-1 font-display text-figure">
          {[species && optionLabel("species", species), optionLabel("class", played.class)].filter(Boolean).join(" ")}
        </p>
        {background && <p className="mt-0.5 text-sheet-words-dim">{optionLabel("background", background)}</p>}
      </div>

      <dl className="grid grid-cols-3 gap-2">
        <Figure label="Hit points" value={played.maxHitPoints} />
        <Figure label="Armor class" value={played.armorClass} />
        <Figure label="Proficiency" value={`+${played.proficiencyBonus}`} />
      </dl>

      <Section title="Abilities">
        {abilitiesNote && <p className="type-small">{abilitiesNote}</p>}
        <div className="grid grid-cols-3 gap-2">
          {ABILITY_SCORES.map((a) => (
            <div key={a} className="flex flex-col items-center gap-1 rounded-well border border-sheet-line px-2 pt-2 pb-2.5">
              <span className="font-mono text-tick tracking-figure text-sheet-words-dim">{SHORT[a]}</span>
              <span className="font-display text-figure">{modifier(played.abilities[a])}</span>
              {score ? score(a) : <span className="font-mono text-meta text-sheet-words-dim">{played.abilities[a]}</span>}
            </div>
          ))}
        </div>
      </Section>

      {children}
      <AttacksAndGear played={played} />

      {played.features.length > 0 && (
        <Section title="What they can do">
          <p className="text-button-small leading-normal">{played.features.map((f) => getFeat(f)?.name ?? f).join(" · ")}</p>
        </Section>
      )}
      <SrdCredit />
    </>
  );
}

function Figure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col-reverse items-center gap-0.5 rounded-well bg-sheet-raised px-1 py-2">
      <dt className="text-meta text-sheet-words-dim">{label}</dt>
      <dd className="font-display text-figure-big leading-[1.1]">{value}</dd>
    </div>
  );
}
