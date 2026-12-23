import { getArmor, getClass, getWeapon, type Weapon } from "@bardcast/srd";
import { z } from "zod";
import type { Item } from "./items.js";
import { abilityScoreModifier } from "./resolution.js";
import type { PlayedSheet, SrdClass } from "./sheet.js";
import { ABILITY_SCORES, type AbilityScore } from "./traits.js";

/**
 * Combat arithmetic over equipped SRD 5.2 gear (CC-BY-4.0): Armor Class and
 * weapon attacks. Pure and deterministic, like sheet.ts and resolution.ts.
 */

export interface ArmorClassBreakdown {
  /** Final Armor Class. */
  value: number;
  /** Base AC before Dexterity, shield, and magic bonuses (10 unarmored, or armor's baseAc). */
  base: number;
  /** Dexterity contribution (capped by medium armor's maxDexBonus, 0 for heavy armor). */
  dexBonus: number;
  /** Shield bonus (typically +2 when a shield is equipped, 0 otherwise). */
  shieldBonus: number;
  /** Combined magic bonus from equipped armor and/or shield. */
  magicBonus: number;
  /** Unarmored Defense bonus (CON for Barbarian, WIS for Monk without shield), or 0. */
  unarmoredDefenseBonus: number;
  /** Name of the equipped armor, or "Unarmored Defense" / "Unarmored". */
  source: string;
  /** Name of the equipped shield, if any. */
  shield?: string;
  /** True when the equipped armor imposes disadvantage on Stealth checks. */
  stealthDisadvantage: boolean;
  /** False when the equipped armor has a Strength minimum the character does not meet. */
  strMinimumMet: boolean;
}

/**
 * Compute a character's Armor Class from their played sheet and current items.
 * Reads equipped `armor` and `shield` entries through `@bardcast/srd`.
 */
export function armorClassOf(
  played: Pick<PlayedSheet, "class" | "abilities">,
  items: readonly Item[],
): ArmorClassBreakdown {
  const dexMod = abilityScoreModifier(played.abilities.dexterity);
  const armorItem = items.find((i) => i.equipped && i.kind === "armor");
  const shieldItem = items.find((i) => i.equipped && i.kind === "shield");
  const srdArmor = armorItem?.srd ? getArmor(armorItem.srd) : undefined;
  const srdShield = shieldItem?.srd ? getArmor(shieldItem.srd) : undefined;

  const shieldBase = shieldItem ? (srdShield?.baseAc ?? 2) : 0;
  const shieldMagic = shieldItem?.bonus ?? 0;

  if (armorItem && srdArmor && srdArmor.category !== "shield") {
    const dexBonus = srdArmor.dexBonus
      ? srdArmor.maxDexBonus !== undefined
        ? Math.min(dexMod, srdArmor.maxDexBonus)
        : dexMod
      : 0;
    const magicBonus = armorItem.bonus + shieldMagic;
    const strMinimumMet = srdArmor.strMinimum === undefined || played.abilities.strength >= srdArmor.strMinimum;
    return {
      value: srdArmor.baseAc + dexBonus + shieldBase + magicBonus,
      base: srdArmor.baseAc,
      dexBonus,
      shieldBonus: shieldBase,
      magicBonus,
      unarmoredDefenseBonus: 0,
      source: armorItem.name,
      ...(shieldItem ? { shield: shieldItem.name } : {}),
      stealthDisadvantage: srdArmor.stealthDisadvantage,
      strMinimumMet,
    };
  }

  // Unarmored: 10 + DEX, or class Unarmored Defense (Barbarian: +CON; Monk without shield: +WIS).
  let unarmoredDefenseBonus = 0;
  let source = "Unarmored";
  if (played.class === "barbarian") {
    const conMod = abilityScoreModifier(played.abilities.constitution);
    if (conMod > 0) {
      unarmoredDefenseBonus = conMod;
      source = "Unarmored Defense";
    }
  } else if (played.class === "monk" && !shieldItem) {
    const wisMod = abilityScoreModifier(played.abilities.wisdom);
    if (wisMod > 0) {
      unarmoredDefenseBonus = wisMod;
      source = "Unarmored Defense";
    }
  }

  return {
    value: 10 + dexMod + unarmoredDefenseBonus + shieldBase + shieldMagic,
    base: 10,
    dexBonus: dexMod,
    shieldBonus: shieldBase,
    magicBonus: shieldMagic,
    unarmoredDefenseBonus,
    source,
    ...(shieldItem ? { shield: shieldItem.name } : {}),
    stealthDisadvantage: false,
    strMinimumMet: true,
  };
}

export const WeaponAttack = z.object({
  /** Stable id of the equipped Item on the sheet/seat. */
  itemId: z.string(),
  /** Display name of the weapon (e.g. "Longsword"). */
  name: z.string(),
  /** SRD equipment index (e.g. "longsword"). */
  srd: z.string(),
  /** Ability supplying the attack & damage modifier ("strength" or "dexterity"). */
  ability: z.enum(ABILITY_SCORES),
  /** Whether the character's class is proficient with this weapon. */
  proficient: z.boolean(),
  /** Total to-hit bonus: abilityMod + (proficient ? proficiencyBonus : 0) + item.bonus. */
  attackBonus: z.number(),
  /** Base damage dice (e.g. "1d8"). */
  damageDice: z.string(),
  /** Flat damage bonus: abilityMod + item.bonus. */
  damageBonus: z.number(),
  /** Damage type (e.g. "slashing", "piercing"). */
  damageType: z.string(),
  /** Versatile two-handed damage dice, if applicable (e.g. "1d10"). */
  twoHandedDamageDice: z.string().optional(),
  properties: z.array(z.string()),
  mastery: z.string().optional(),
  range: z.enum(["melee", "ranged"]),
  normalRange: z.number().optional(),
  longRange: z.number().optional(),
});
export type WeaponAttack = z.infer<typeof WeaponAttack>;

/** Whether `cls` has weapon proficiency with `weapon` per @bardcast/srd. */
export function isProficientWithWeapon(cls: SrdClass, weapon: Weapon): boolean {
  const data = getClass(cls);
  if (!data) return false;
  const profs = new Set(data.proficiencies.map((p) => p.index));
  if (profs.has(`${weapon.category}-weapons`)) return true;
  if (profs.has(weapon.index) || profs.has(`${weapon.index}s`)) return true;
  return false;
}

/**
 * Compute attack and damage math for every equipped SRD weapon on a character.
 * Finesse weapons automatically pick the higher of Strength or Dexterity;
 * ranged weapons use Dexterity; melee weapons use Strength.
 */
export function attacksOf(
  played: Pick<PlayedSheet, "class" | "abilities" | "proficiencyBonus">,
  items: readonly Item[],
): WeaponAttack[] {
  const strMod = abilityScoreModifier(played.abilities.strength);
  const dexMod = abilityScoreModifier(played.abilities.dexterity);
  const attacks: WeaponAttack[] = [];

  for (const item of items) {
    if (!item.equipped || item.kind !== "weapon" || !item.srd) continue;
    const weapon = getWeapon(item.srd);
    if (!weapon) continue;

    let ability: AbilityScore;
    if (weapon.properties.includes("finesse")) {
      ability = dexMod >= strMod ? "dexterity" : "strength";
    } else if (weapon.range === "ranged") {
      ability = "dexterity";
    } else {
      ability = "strength";
    }

    const abilityMod = ability === "dexterity" ? dexMod : strMod;
    const proficient = isProficientWithWeapon(played.class, weapon);
    const attackBonus = abilityMod + (proficient ? played.proficiencyBonus : 0) + item.bonus;
    const damageBonus = abilityMod + item.bonus;

    attacks.push({
      itemId: item.id,
      name: item.name,
      srd: weapon.index,
      ability,
      proficient,
      attackBonus,
      damageDice: weapon.damage.dice,
      damageBonus,
      damageType: weapon.damage.type,
      ...(weapon.twoHandedDamage ? { twoHandedDamageDice: weapon.twoHandedDamage.dice } : {}),
      properties: [...weapon.properties],
      ...(weapon.mastery ? { mastery: weapon.mastery } : {}),
      range: weapon.range,
      ...(weapon.normalRange !== undefined ? { normalRange: weapon.normalRange } : {}),
      ...(weapon.longRange !== undefined ? { longRange: weapon.longRange } : {}),
    });
  }

  return attacks;
}
