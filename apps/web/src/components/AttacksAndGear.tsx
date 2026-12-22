import { color, font, shape } from "@bardcast/brand";
import type { Item, PlayedSeat } from "@bardcast/domain";
import type { CSSProperties } from "react";

const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));
const heading: CSSProperties = { fontFamily: font.mono, fontSize: 11, color: color.inkDim };

/** Ten sheets of parchment are one line, not ten. */
function counted(items: readonly Item[]): Array<{ item: Item; count: number }> {
  const groups = new Map<string, { item: Item; count: number }>();
  for (const item of items) {
    const key = `${item.name}|${item.bonus}|${item.equipped}`;
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { item, count: 1 });
  }
  return [...groups.values()];
}

/** What they fight with and carry, on vellum. */
export function AttacksAndGear({ played }: { played: Pick<PlayedSeat, "attacks" | "items"> }) {
  if (!played.attacks.length && !played.items.length) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 6, borderTop: `1px solid ${color.vellumLine}` }}>
      {played.attacks.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={heading}>attacks</span>
          {played.attacks.map((atk) => (
            <div key={atk.itemId} style={{ display: "flex", justifyContent: "space-between", fontSize: 14, gap: 8 }}>
              <span style={{ fontWeight: 500 }}>{atk.name}</span>
              <span style={{ fontFamily: font.mono, fontSize: 12, color: color.inkDim }}>
                {signed(atk.attackBonus)} · {atk.damageDice}
                {atk.damageBonus ? signed(atk.damageBonus) : ""} {atk.damageType}
              </span>
            </div>
          ))}
        </div>
      )}
      {played.items.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={heading}>gear</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {counted(played.items).map(({ item, count }) => (
              <span
                key={item.id}
                style={{ fontSize: 12, padding: "2px 7px", borderRadius: shape.radius.chip, border: `1px solid ${color.vellumLine}`, color: item.equipped ? color.ink : color.inkDim }}
              >
                {item.name}
                {item.bonus ? ` ${signed(item.bonus)}` : ""}
                {count > 1 ? ` ×${count}` : ""}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
