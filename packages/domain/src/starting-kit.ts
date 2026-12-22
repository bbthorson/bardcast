import { getBackground, getClass, getEquipment, getFeature, type Equipment } from "@bardcast/srd";
import type { Item, ItemKind, ItemSource } from "./items.js";
import type { SrdClass } from "./sheet.js";

/**
 * SRD 5.2 starting kits and origin feats (CC-BY-4.0).
 *
 * Used both when a character's first sheet is created (session zero) and when
 * a character takes a seat at a table with `gearPolicy: "starting"`.
 */

function itemKindOf(entry: Equipment): ItemKind {
  if (entry.kind === "weapon") return "weapon";
  if (entry.kind === "armor") return entry.category === "shield" ? "shield" : "armor";
  return "gear";
}

/** The origin feat index granted by an SRD 5.2 background, if known. */
export function originFeatOf(background: string | undefined): string | undefined {
  if (!background) return undefined;
  return getBackground(background)?.feat.index;
}

/** What a level 1 character can do: their class's features by name, then the origin feat's index. */
export function startingFeatures(cls: SrdClass, background?: string): string[] {
  const features = (getClass(cls)?.levels[0]?.features ?? []).map((index) => getFeature(index)?.name ?? index);
  const feat = originFeatOf(background);
  return feat && !features.includes(feat) ? [...features, feat] : features;
}

/**
 * Build the default SRD 5.2 starting kit (option A) for `cls` and optional
 * `background`. Auto-equips the first armor, first shield, and first weapon
 * so AC and attacks are immediately playable out of the box.
 */
export function startingKitFor(cls: SrdClass, background?: string, source: ItemSource = "start"): Item[] {
  const entries: Array<{ equipment: string; count: number }> = [
    ...(getClass(cls)?.startingKit.options[0]?.items ?? []),
    ...(background ? (getBackground(background)?.startingKit.options[0]?.items ?? []) : []),
  ];

  const items: Item[] = [];
  const counts = new Map<string, number>();
  let equippedArmor = false;
  let equippedShield = false;
  let equippedWeapon = false;

  for (const { equipment: index, count } of entries) {
    const entry = getEquipment(index);
    if (!entry) continue;
    const kind = itemKindOf(entry);

    for (let i = 0; i < count; i++) {
      const seen = (counts.get(index) ?? 0) + 1;
      counts.set(index, seen);
      const id = seen === 1 ? index : `${index}-${seen}`;

      let equipped = false;
      if (kind === "armor" && !equippedArmor) {
        equipped = true;
        equippedArmor = true;
      } else if (kind === "shield" && !equippedShield) {
        equipped = true;
        equippedShield = true;
      } else if (kind === "weapon" && !equippedWeapon) {
        equipped = true;
        equippedWeapon = true;
      }

      items.push({
        id,
        name: entry.name,
        kind,
        srd: entry.index,
        bonus: 0,
        equipped,
        source,
      });
    }
  }

  return items;
}
