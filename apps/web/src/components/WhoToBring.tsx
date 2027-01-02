import { Button, RowText } from "@bardcast/app-kit";
import { color } from "@bardcast/brand";
import type { OwnCharacter } from "@bardcast/domain";

/** Which of your characters is coming. */
export function WhoToBring({ mine, chosen, onChoose }: { mine: OwnCharacter[]; chosen: string | null; onChoose: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Who are you bringing?" className="flex flex-col gap-2.5">
      <p className="type-label">Who are you bringing?</p>
      {mine.map((c) => (
        <Button
          key={c.id}
          look="bare"
          role="radio"
          aria-checked={c.id === chosen}
          onClick={() => onChoose(c.id)}
          className="card flex text-left"
          style={{ border: `2px solid ${c.id === chosen ? color.sheetWords : "transparent"}` }}
        >
          <RowText title={c.profile.displayName} note={`level ${c.level}${c.profile.concept ? ` · ${c.profile.concept}` : ""}`} />
        </Button>
      ))}
    </div>
  );
}
