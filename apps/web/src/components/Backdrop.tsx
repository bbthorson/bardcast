import { useReducedMotion, useViewport } from "@bardcast/app-kit";
import { scene } from "@bardcast/brand";
import { memo, useMemo } from "react";
import { WoodsBackdrop, type Ground, type Walk } from "../lands/forest.js";
import { useLook } from "../lands/look.js";
import { Fire } from "./Fire.js";
import { VoiceSmoke } from "./VoiceSmoke.js";

/**
 * What's behind every page here once you're signed in, so nothing after the
 * walk to the tavern is a different place. With `fire`, one is lit at the bottom.
 */
export const Backdrop = memo(function Backdrop({ fire = false }: { fire?: boolean }) {
  const { Behind } = useLook();
  return fire ? <Camp /> : <Behind />;
});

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
