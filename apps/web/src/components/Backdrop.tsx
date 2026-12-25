import { useReducedMotion, useViewport, WoodsBackdrop, type Ground, type Walk } from "@bardcast/app-kit";
import { scene } from "@bardcast/brand";
import { memo, useEffect, useMemo, useState } from "react";
import { Fire } from "./Fire.js";
import { VoiceSmoke } from "./VoiceSmoke.js";

/**
 * The woods behind every page here once you're signed in, so nothing after the
 * walk to the tavern is a different place. With `fire`, one is lit at the bottom.
 */
export const Backdrop = memo(function Backdrop({ fire = false }: { fire?: boolean }) {
  return fire ? <Camp /> : <WoodsBackdrop />;
});

/** The same woods going slowly by, for the party on the path (docs/play.md). They come to rest after a while. */
export const PassingWoods = memo(function PassingWoods() {
  const still = useReducedMotion();
  const [walked, setWalked] = useState(0);
  useEffect(() => {
    // Drawn once where they are, or there's nothing to move from.
    const frame = requestAnimationFrame(() => setWalked(Infinity));
    return () => cancelAnimationFrame(frame);
  }, []);
  return <WoodsBackdrop walked={still ? 0 : walked} transition={`transform ${PASSING_MS}ms ease-out`} />;
});
const PASSING_MS = 90_000;

const HERE: Walk = { stops: [], length: 0 };

function Camp() {
  const still = useReducedMotion();
  const { vw, vh } = useViewport();
  const fireY = vh - 92;
  const ground = useMemo<Ground>(() => ({ walk: HERE, half: vw / 2, height: vh, lead: vh, fireY }), [vw, vh, fireY]);
  return (
    <WoodsBackdrop clearing={fireY}>
      <VoiceSmoke ground={ground} lane={0} tint={scene.smokeBone} from={150} heard />
      <div className="absolute left-1/2 h-45 w-41 -translate-x-1/2 scale-72" style={{ top: fireY - 128 }}>
        <Fire motion={!still} />
      </div>
    </WoodsBackdrop>
  );
}
