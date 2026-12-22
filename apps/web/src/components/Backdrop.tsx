import { placeScene, scene, voiceColor, walkScene } from "@bardcast/brand";
import { memo, useMemo } from "react";
import { useReducedMotion, useViewport } from "../motion.js";
import { Fire } from "../screens/landing/Fire.js";
import type { Walk } from "../screens/landing/path.js";
import { VoiceSmoke, Woods, type Ground } from "../screens/landing/World.js";
import { Pose } from "./place/Figure.js";

/** Somebody at the fire. */
export interface Camper {
  id: string;
  /** Which of `placeScene.looks` they wear. */
  look: number;
  hue: number;
  isMe: boolean;
}

/** One screen of trail, straight up the middle. */
const HERE: Walk = { stops: [], length: 0, end: 0 };
/** How much of the bottom of the screen the fire and whoever's round it take up. */
export const CAMP_HEIGHT = 190;
/** Out from the fire, and down from it: near seats first. */
const SEATS = [[-60, 26], [60, 26], [-114, 6], [114, 6], [-26, 48], [30, 50], [-164, 28], [164, 28]] as const;

/**
 * The woods behind every page once you're signed in, so nothing after the walk to
 * the tavern is a different place. Stays put while the page moves over it. With
 * `camp`, the fire is lit at the bottom with those people round it.
 */
export const Backdrop = memo(function Backdrop({ camp }: { camp?: readonly Camper[] | undefined }) {
  const still = useReducedMotion();
  const { vw, vh } = useViewport();
  const fireY = vh - 92;
  const lit = camp !== undefined;
  const ground = useMemo<Ground>(
    () => ({ walk: HERE, half: Math.ceil(vw / 2) + 30, height: vh, lead: vh, fireY: lit ? fireY : vh * 2, wide: false }),
    [vw, vh, fireY, lit],
  );
  return (
    <div aria-hidden style={{ position: "fixed", inset: 0, zIndex: -1, overflow: "hidden", background: walkScene.ground }}>
      <Woods ground={ground} />
      {lit && (
        <>
          <VoiceSmoke ground={ground} lane={0} tint={scene.smokeBone} from={150} heard />
          <div style={{ position: "absolute", left: "50%", top: fireY - 128, width: 164, height: 180, transform: "translateX(-50%) scale(0.72)" }}>
            <Fire motion={!still} />
          </div>
          <svg width={1} height={1} style={{ position: "absolute", left: "50%", top: fireY, overflow: "visible" }}>
            {[...camp]
              .slice(0, SEATS.length)
              .map((c, i) => ({ ...c, x: SEATS[i]![0], y: SEATS[i]![1] }))
              .sort((a, b) => a.y - b.y)
              .map((c) => (
                <g key={c.id} transform={`translate(${c.x} ${c.y})`}>
                  <Pose look={c.look} cloak={voiceColor(c.hue)} edge={c.isMe ? placeScene.cutout.me : placeScene.cutout.party} />
                </g>
              ))}
          </svg>
        </>
      )}
    </div>
  );
});
