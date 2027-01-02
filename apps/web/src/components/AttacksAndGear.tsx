import type { Item, PlayedSeat } from "@bardcast/domain";

const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));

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

/** What they fight with and carry, on a sheet of paper. */
export function AttacksAndGear({ played }: { played: Pick<PlayedSeat, "attacks" | "items"> }) {
  if (!played.attacks.length && !played.items.length) return null;
  return (
    <div className="flex flex-col gap-2.5 border-t border-t-sheet-line pt-1.5">
      {played.attacks.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="type-meta">attacks</span>
          {played.attacks.map((atk) => (
            <div key={atk.itemId} className="flex justify-between gap-2 text-label">
              <span className="font-medium">{atk.name}</span>
              <span className="font-mono text-meta text-sheet-words-dim">
                {signed(atk.attackBonus)} · {atk.damageDice}
                {atk.damageBonus ? signed(atk.damageBonus) : ""} {atk.damageType}
              </span>
            </div>
          ))}
        </div>
      )}
      {played.items.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="type-meta">gear</span>
          <div className="flex flex-wrap gap-1.5">
            {counted(played.items).map(({ item, count }) => (
              <span
                key={item.id}
                className={`rounded-chip border border-sheet-line px-1.75 py-0.5 text-meta ${item.equipped ? "text-sheet-words" : "text-sheet-words-dim"}`}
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
