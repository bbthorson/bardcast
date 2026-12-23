import { useReducedMotion, useViewport, WoodsBackdrop } from "@bardcast/app-kit";
import { placeScene, voiceColor } from "@bardcast/brand";
import { Fire } from "../../components/Fire.js";
import { Fog } from "../../components/Fog.js";
import { Figure } from "../../components/place/Figure.js";
import { CAST, type Who } from "./demo.js";

/** Where the story has got to: by the fire, on the road, in the mist, or after the roll. */
export type Leg = "camp" | "road" | "mist" | "after";

type Spot = [x: number, fromBottom: number];
/** From the middle of the page and up from whatever is at its foot. */
const SPOTS: Record<"mara" | "tomas" | "third", { camp: Spot; ahead: Spot; after: Spot }> = {
  third: { camp: [132, 18], ahead: [10, 250], after: [-46, 110] },
  mara: { camp: [48, 20], ahead: [-12, 215], after: [58, 54] },
  tomas: { camp: [90, 32], ahead: [14, 180], after: [104, 88] },
};
const YOU: Spot = [0, 40];
const WALK_MS = 5000;

/** The road behind the demo: three people leave the fire for the tavern, and you go after them. */
export function Road({
  leg,
  sight,
  speaking,
  lantern = sight.length > 0,
  closing = false,
  lift,
}: {
  leg: Leg;
  /** Who you can still see, after the roll. */
  sight: readonly Who[];
  speaking: Who | null;
  /** Whether the mist thins enough, after, to see a light. */
  lantern?: boolean;
  /** The mist comes in as you watch. */
  closing?: boolean;
  /** How much of the bottom of the screen is taken: they all stand above it. */
  lift: number;
}) {
  const still = useReducedMotion();
  const { vh } = useViewport();
  const fireY = vh - 40;
  const above = { position: "absolute", inset: 0, transform: `translateY(${-lift}px)`, transition: still || !lift ? "none" : "transform 700ms ease" } as const;
  const place = ([x, up]: Spot, ms: number) => ({ transform: `translate(${x}px,${vh - up}px)`, transition: still ? "none" : `transform ${ms}ms linear, opacity 1200ms ease` });

  return (
    <>
      <WoodsBackdrop clearing={vh - 200}>
        <div style={above}>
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
        </div>
      </WoodsBackdrop>
      <Fog thickness={leg === "mist" ? "thick" : leg === "after" ? (lantern ? "thin" : "thick") : "gone"} closing={closing} lift={lift} />
    </>
  );
}
