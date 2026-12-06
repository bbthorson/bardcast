import { backgrounds, classes } from "@bardcast/srd";
import { describe, expect, it } from "vitest";
import { armorClassOf, attacksOf } from "./combat.js";
import type { Item } from "./items.js";
import { joinCampaign, playSeat } from "./seat.js";
import { CharacterSheet, playSheet, type SrdClass } from "./sheet.js";
import { originFeatOf, startingKitFor } from "./starting-kit.js";

const BASE_ABILITIES = {
  strength: 16, // +3
  dexterity: 14, // +2
  constitution: 14, // +2
  intelligence: 10, // +0
  wisdom: 14, // +2
  charisma: 10, // +0
};

function makeSheet(cls: SrdClass = "fighter", abilities = BASE_ABILITIES): CharacterSheet {
  return CharacterSheet.parse({
    character: "at://did:plc:alice/game.bardcast.character.profile/1",
    class: cls,
    abilities,
    createdAt: "2026-01-01T00:00:00Z",
  });
}

function item(partial: Partial<Item> & Pick<Item, "id" | "name" | "kind">): Item {
  return { bonus: 0, equipped: true, source: "start", ...partial };
}

describe("armorClassOf (SRD 5.2)", () => {
  it("computes unarmored AC as 10 + DEX", () => {
    const played = playSheet(makeSheet("wizard"));
    expect(armorClassOf(played, [])).toMatchObject({
      value: 12,
      base: 10,
      dexBonus: 2,
      shieldBonus: 0,
      source: "Unarmored",
      stealthDisadvantage: false,
      strMinimumMet: true,
    });
  });

  it("applies light, medium (DEX capped at +2), and heavy (no DEX, STR minimum, stealth disadvantage) armor", () => {
    const played = playSheet(makeSheet("fighter", { ...BASE_ABILITIES, dexterity: 18, strength: 12 })); // DEX +4, STR 12

    // Light armor: Studded Leather (12 + full DEX 4 = 16)
    expect(
      armorClassOf(played, [item({ id: "a", name: "Studded Leather Armor", kind: "armor", srd: "studded-leather-armor" })]),
    ).toMatchObject({ value: 16, base: 12, dexBonus: 4, stealthDisadvantage: false, strMinimumMet: true });

    // Medium armor: Half Plate (15 + capped DEX 2 = 17, stealth disadvantage)
    expect(
      armorClassOf(played, [item({ id: "a", name: "Half Plate Armor", kind: "armor", srd: "half-plate-armor" })]),
    ).toMatchObject({ value: 17, base: 15, dexBonus: 2, stealthDisadvantage: true, strMinimumMet: true });

    // Heavy armor: Chain Mail (16 + 0 DEX, STR 13 minimum not met by STR 12) + Shield (+2) + magic +1 armor = 19
    expect(
      armorClassOf(played, [
        item({ id: "a", name: "Chain Mail +1", kind: "armor", srd: "chain-mail", bonus: 1 }),
        item({ id: "s", name: "Shield", kind: "shield", srd: "shield" }),
      ]),
    ).toMatchObject({
      value: 19,
      base: 16,
      dexBonus: 0,
      shieldBonus: 2,
      magicBonus: 1,
      stealthDisadvantage: true,
      strMinimumMet: false,
    });
  });

  it("applies Barbarian (10 + DEX + CON, shield allowed) and Monk (10 + DEX + WIS, no shield) Unarmored Defense", () => {
    const barb = playSheet(makeSheet("barbarian")); // DEX +2, CON +2
    expect(
      armorClassOf(barb, [item({ id: "s", name: "Shield", kind: "shield", srd: "shield" })]),
    ).toMatchObject({ value: 16, unarmoredDefenseBonus: 2, shieldBonus: 2, source: "Unarmored Defense" });

    const monk = playSheet(makeSheet("monk")); // DEX +2, WIS +2
    expect(armorClassOf(monk, [])).toMatchObject({ value: 14, unarmoredDefenseBonus: 2, source: "Unarmored Defense" });
    // Carrying a shield turns off Monk Unarmored Defense (10 + DEX 2 + Shield 2 = 14, unarmoredDefenseBonus 0)
    expect(
      armorClassOf(monk, [item({ id: "s", name: "Shield", kind: "shield", srd: "shield" })]),
    ).toMatchObject({ value: 14, unarmoredDefenseBonus: 0, shieldBonus: 2, source: "Unarmored" });
  });
});

describe("attacksOf (SRD 5.2)", () => {
  it("computes melee, finesse, ranged, proficiency, and magic bonuses", () => {
    const rogue = playSheet(makeSheet("rogue", { ...BASE_ABILITIES, strength: 10, dexterity: 16 })); // STR +0, DEX +3, prof +2
    const attacks = attacksOf(rogue, [
      // Finesse + Rogue proficient (rapiers) + magic +1: +3 + 2 + 1 = +6 to hit, +4 dmg
      item({ id: "w1", name: "Rapier +1", kind: "weapon", srd: "rapier", bonus: 1 }),
      // Ranged + simple weapon (shortbow): +3 + 2 = +5 to hit, +3 dmg
      item({ id: "w2", name: "Shortbow", kind: "weapon", srd: "shortbow" }),
      // Martial melee not in Rogue proficiencies (greataxe): STR +0, not proficient -> +0 to hit
      item({ id: "w3", name: "Greataxe", kind: "weapon", srd: "greataxe" }),
      // Unequipped weapon is ignored
      item({ id: "w4", name: "Dagger", kind: "weapon", srd: "dagger", equipped: false }),
    ]);

    expect(attacks).toHaveLength(3);
    expect(attacks[0]).toMatchObject({
      itemId: "w1",
      ability: "dexterity",
      proficient: true,
      attackBonus: 6,
      damageDice: "1d8",
      damageBonus: 4,
      damageType: "piercing",
    });
    expect(attacks[1]).toMatchObject({
      itemId: "w2",
      ability: "dexterity",
      proficient: true,
      attackBonus: 5,
      damageBonus: 3,
      range: "ranged",
    });
    expect(attacks[2]).toMatchObject({
      itemId: "w3",
      ability: "strength",
      proficient: false,
      attackBonus: 0,
      damageBonus: 0,
    });
  });

  it("picks Strength on a finesse weapon when Strength exceeds Dexterity", () => {
    const fighter = playSheet(makeSheet("fighter", { ...BASE_ABILITIES, strength: 18, dexterity: 12 })); // STR +4, DEX +1
    const [dagger] = attacksOf(fighter, [item({ id: "d", name: "Dagger", kind: "weapon", srd: "dagger" })]);
    expect(dagger).toMatchObject({ ability: "strength", proficient: true, attackBonus: 6, damageBonus: 4 });
  });
});

describe("startingKitFor and originFeatOf", () => {
  it("builds a valid starting kit with unique IDs for every SRD class and background", () => {
    for (const cls of classes) {
      for (const bg of backgrounds) {
        const kit = startingKitFor(cls.index as SrdClass, bg.index);
        expect(kit.length, `${cls.index}/${bg.index}`).toBeGreaterThan(0);
        const ids = new Set(kit.map((i) => i.id));
        expect(ids.size, `unique ids for ${cls.index}/${bg.index}`).toBe(kit.length);
        expect(originFeatOf(bg.index)).toBe(bg.feat.index);
      }
    }
  });

  it("auto-equips starting gear so playSeat immediately exposes live AC and attacks", () => {
    const sheet = makeSheet("fighter");
    const kit = startingKitFor("fighter", "soldier");
    const seat = joinCampaign({
      campaign: "at://campaign.thornwood",
      sheet,
      sheetRef: { uri: "at://did:plc:alice/game.bardcast.character.sheet/1", cid: "bafy1" },
      startingLevel: 1,
      startingKit: kit,
      createdAt: "2026-01-01T00:00:00Z",
    });
    const played = playSeat(seat)!;
    expect(played.armorClass).toBeGreaterThanOrEqual(16); // Fighter starts with Chain Mail (16)
    expect(played.attacks.length).toBeGreaterThanOrEqual(1);
  });
});
