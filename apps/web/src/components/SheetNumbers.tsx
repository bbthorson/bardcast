import { color, font, shape } from "@bardcast/brand";
import { ABILITY_SCORES, optionLabel, type AbilityScore, type PlayedSeat } from "@bardcast/domain";
import { getFeat } from "@bardcast/srd";
import { SRD_ATTRIBUTION } from "@bardcast/srd/source";
import type { ReactNode } from "react";
import { styles } from "../ui.js";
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
 * The part of a character sheet you play with, on vellum: the same at the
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
        <p style={{ ...styles.vellumEyebrow, margin: 0 }}>Level {played.level}</p>
        <p style={{ fontFamily: font.display, fontSize: 22, margin: "4px 0 0" }}>
          {[species && optionLabel("species", species), optionLabel("class", played.class)].filter(Boolean).join(" ")}
        </p>
        {background && <p style={{ margin: "2px 0 0", color: color.inkDim }}>{optionLabel("background", background)}</p>}
      </div>

      <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
        <Figure label="Hit points" value={played.maxHitPoints} />
        <Figure label="Armor class" value={played.armorClass} />
        <Figure label="Proficiency" value={`+${played.proficiencyBonus}`} />
      </dl>

      <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <p style={{ ...styles.vellumEyebrow, margin: 0 }}>Abilities</p>
        {abilitiesNote && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, color: color.inkDim }}>{abilitiesNote}</p>}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
          {ABILITY_SCORES.map((a) => (
            <div key={a} style={{ border: `1px solid ${color.vellumLine}`, borderRadius: shape.radius.well, padding: "8px 8px 10px", display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
              <span style={{ fontFamily: font.mono, fontSize: 11, letterSpacing: "0.06em", color: color.inkDim }}>{SHORT[a]}</span>
              <span style={{ fontFamily: font.display, fontSize: 22 }}>{modifier(played.abilities[a])}</span>
              {score ? score(a) : <span style={{ fontFamily: font.mono, fontSize: 12, color: color.inkDim }}>{played.abilities[a]}</span>}
            </div>
          ))}
        </div>
      </section>

      {children}
      <AttacksAndGear played={played} />

      {played.features.length > 0 && (
        <section style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <p style={{ ...styles.vellumEyebrow, margin: 0 }}>What they can do</p>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>{played.features.map((f) => getFeat(f)?.name ?? f).join(" · ")}</p>
        </section>
      )}
      <p style={{ margin: 0, fontSize: 11, lineHeight: 1.4, color: color.inkDim }}>{SRD_ATTRIBUTION}</p>
    </>
  );
}

function Figure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column-reverse", alignItems: "center", gap: 2, background: color.vellumRaised, borderRadius: shape.radius.well, padding: "8px 4px" }}>
      <dt style={{ fontSize: 12, color: color.inkDim }}>{label}</dt>
      <dd style={{ margin: 0, fontFamily: font.display, fontSize: 26, lineHeight: 1.1 }}>{value}</dd>
    </div>
  );
}
