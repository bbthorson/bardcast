import { useReducedMotion, useViewport, WoodsBackdrop, type Ground, type Walk } from "@bardcast/app-kit";
import { scene } from "@bardcast/brand";
import { memo, useMemo } from "react";
import { Fire } from "../screens/landing/Fire.js";
import { VoiceSmoke } from "../screens/landing/World.js";

/**
 * The woods behind every page here once you're signed in, so nothing after the
 * walk to the tavern is a different place. With `fire`, one is lit at the bottom.
 */
export const Backdrop = memo(function Backdrop({ fire = false }: { fire?: boolean }) {
  return fire ? <Camp /> : <WoodsBackdrop />;
});

const HERE: Walk = { stops: [], length: 0, end: 0 };

function Camp() {
  const still = useReducedMotion();
  const { vw, vh } = useViewport();
  const fireY = vh - 92;
  const ground = useMemo<Ground>(() => ({ walk: HERE, half: vw / 2, height: vh, lead: vh, fireY, wide: false }), [vw, vh, fireY]);
  return (
    <WoodsBackdrop clearing={fireY}>
      <VoiceSmoke ground={ground} lane={0} tint={scene.smokeBone} from={150} heard />
      <div style={{ position: "absolute", left: "50%", top: fireY - 128, width: 164, height: 180, transform: "translateX(-50%) scale(0.72)" }}>
        <Fire motion={!still} />
      </div>
    </WoodsBackdrop>
  );
}
