import { useReducedMotion } from "@bardcast/app-kit";
import { placeScene, voiceColor } from "@bardcast/brand";
import { useEffect, useState } from "react";
import { Figure } from "../place/Figure.js";

/** How long they walk after somebody speaks, and how far down the road that takes them. */
export const WALK_MS = 7000;
const STRIDE = 150;

/**
 * The party walks on whenever something new is said, and for as long as somebody's
 * being listened to, then stops. A road that never rests is tiring to read over.
 */
export function useWalk(newest: string | undefined, listening: boolean): { walked: number; walking: boolean } {
  const still = useReducedMotion();
  const [walked, setWalked] = useState(0);
  const [walking, setWalking] = useState(false);
  useEffect(() => {
    if (still || (newest === undefined && !listening)) return;
    const on = () => {
      setWalked((w) => w + STRIDE);
      setWalking(true);
    };
    // Drawn once where they are, or there's nothing to move from.
    const start = setTimeout(on, 50);
    const more = listening ? setInterval(on, WALK_MS) : undefined;
    const rest = listening ? undefined : setTimeout(() => setWalking(false), WALK_MS);
    return () => {
      clearTimeout(start);
      clearInterval(more);
      clearTimeout(rest);
    };
  }, [newest, listening, still]);
  return { walked, walking: walking && !still };
}

export interface Walker {
  id: string;
  name: string;
  hue: number;
  /** Their place in the party, which is how they look everywhere. */
  look: number;
  you: boolean;
}

/** Everyone on the road, just above the button, in two rows if there are more than four. Whoever's being listened to stands out. */
export function Party({ walkers, walking, speaking }: { walkers: Walker[]; walking: boolean; /** Whose voice is playing. */ speaking: string | undefined }) {
  return (
    <ul aria-label="On the road" className="flex max-w-72 flex-wrap items-end justify-center gap-x-3 gap-y-1 self-center pb-1.5">
      {walkers.map((w) => {
        const colour = voiceColor(w.hue);
        const talking = w.id === speaking;
        return (
          <li key={w.id} className="flex w-14 flex-col items-center gap-0.5">
            <span className={`max-w-full truncate rounded-chip border bg-wash-behind px-1.5 text-note font-semibold ${talking ? "border-current" : "border-transparent"}`} style={{ color: colour }}>
              {w.name}
            </span>
            <svg aria-hidden width={44} height={52} viewBox="-29 -62 58 69">
              <Figure look={w.look} cloak={colour} edge={talking ? colour : w.you ? placeScene.cutout.me : placeScene.cutout.party} walking={walking} />
            </svg>
          </li>
        );
      })}
    </ul>
  );
}
