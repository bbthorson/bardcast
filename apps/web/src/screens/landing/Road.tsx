import { useReducedMotion, useViewport, WoodsBackdrop } from "@bardcast/app-kit";
import { placeScene, voiceColor } from "@bardcast/brand";
import { Fire } from "../../components/Fire.js";
import { Fog } from "../../components/Fog.js";
import { Figure } from "../../components/place/Figure.js";
import { CAST, type Who } from "./demo.js";

/** Where the story has got to: by the fire, on the road, in the mist, or after the roll. */
export type Leg = "camp" | "road" | "mist" | "after";

type Spot = [x: number, fromBottom: number];
/** From the middle of the page and up from its foot, low enough by the fire to be seen under the words on a phone. You stand where the walk to the tavern starts (CreationWalk). */
const SPOTS: Record<"mara" | "tomas" | "third", { camp: Spot; ahead: Spot; after: Spot }> = {
  third: { camp: [152, 42], ahead: [10, 350], after: [-46, 150] },
  mara: { camp: [52, 44], ahead: [-12, 300], after: [58, 84] },
  tomas: { camp: [102, 56], ahead: [14, 250], after: [104, 128] },
};
const YOU: Spot = [0, 64];
const WALK_MS = 5000;

/** The road behind the demo: three people leave the fire for the tavern, and you go after them. */
export function Road({ leg, sight, speaking }: { leg: Leg; /** Who you can still see, after the roll. */ sight: readonly Who[]; speaking: Who | null }) {
  const still = useReducedMotion();
  const { vh } = useViewport();
  const fireY = vh - 64;
  const place = ([x, up]: Spot, ms: number) => ({ transform: `translate(${x}px,${vh - up}px)`, transition: still ? "none" : `transform ${ms}ms linear, opacity 1200ms ease` });

  return (
    <>
      <WoodsBackdrop clearing={fireY}>
        <div style={{ position: "absolute", left: "50%", top: fireY - 130, width: 164, height: 180, transform: "translateX(-190px) scale(0.8)" }}>
          <Fire motion={!still} />
        </div>
        <svg width={1} height={1} style={{ position: "absolute", left: "50%", top: 0, overflow: "visible" }}>
          {(["third", "mara", "tomas"] as const).map((who) => {
            const { hue, look } = CAST[who];
            const spot = SPOTS[who][leg === "camp" ? "camp" : leg === "after" ? "after" : "ahead"];
            const seen = leg === "camp" || leg === "road" || (leg === "after" && sight.includes(who));
            return (
              // Whoever comes back does it out of the fog, not down the road.
              <g key={who} style={{ ...place(spot, leg === "road" ? WALK_MS : 0), opacity: seen ? 1 : 0 }}>
                <Figure look={look} cloak={voiceColor(hue)} edge={speaking === who ? voiceColor(hue) : placeScene.cutout.party} walking={leg === "road" && !still} back={leg === "road"} />
              </g>
            );
          })}
          <g style={place(YOU, 0)}>
            <Figure look="ghost" edge={placeScene.cutout.me} walking={leg === "road" && !still} back={leg === "road"} />
          </g>
        </svg>
      </WoodsBackdrop>
      <Fog thickness={leg === "mist" ? "thick" : leg === "after" ? (sight.length ? "thin" : "thick") : "gone"} />
    </>
  );
}
