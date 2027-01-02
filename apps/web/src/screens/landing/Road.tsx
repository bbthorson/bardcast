import { useReducedMotion, useViewport } from "@bardcast/app-kit";
import { placeScene, voiceColor, voiceHues } from "@bardcast/brand";
import type { AtTheFire } from "@bardcast/domain";
import { Daylight } from "../../components/Daylight.js";
import { Fire } from "../../components/Fire.js";
import { Fog } from "../../components/Fog.js";
import { Figure } from "../../components/place/Figure.js";
import { WoodsBackdrop } from "../../lands/forest.js";
import { SIDEWAYS } from "./Camp.js";
import { CAST, type Moment, type Who } from "./demo.js";

type Spot = [x: number, fromBottom: number];
/** From the middle of the page and up from whatever is at its foot. */
const SPOTS: Record<"mara" | "tomas" | "third", { camp: Spot; ahead: Spot; after: Spot }> = {
  third: { camp: [68, 218], ahead: [12, 300], after: [-46, 110] },
  mara: { camp: [-22, 200], ahead: [-14, 268], after: [58, 54] },
  tomas: { camp: [118, 190], ahead: [14, 234], after: [104, 88] },
};
/** Where friends sit: nearest first. */
export const SEATS = ["mara", "tomas", "third"] as const;
/** On your own, a good way short of the fire; behind the rocks; and on the road after them. */
const YOU: Record<"camp" | "hidden" | "road", Spot> = { camp: [-34, 44], hidden: [-92, 44], road: [0, 40] };
const FIRE: Spot = [50, 176];
const ROCKS: Spot = [-94, 30];
const aside = ([x, up]: Spot): Spot => [x + 150, up * 0.5];
/** How long they walk, how far the camp falls behind, and how long you take to hide. */
const WALK_MS = 7000;
const WALKED = 120;
const HIDE_MS = 600;
/** The story's time of day, before and after the walk. */
const HOURS = { camp: 5, road: 6.6 };

/** The road behind the home page: three people leave their fire, and you go after them into the mist. */
export function Road({
  moment,
  sight,
  speaking,
  lantern = sight.length > 0,
  closing = false,
  friends,
  lift,
}: {
  moment: Moment;
  /** Who you can still see, after the roll. */
  sight: readonly Who[];
  speaking: Who | null;
  /** Whether the mist thins enough, after, to see a light. */
  lantern?: boolean;
  /** The mist comes in as you watch. */
  closing?: boolean;
  /** Who's at the fire, when it isn't the three strangers. They look as they do in their campaign. */
  friends?: AtTheFire["friends"] | undefined;
  /** How much of the bottom of the screen is taken: they all stand above it. */
  lift: number;
}) {
  const still = useReducedMotion();
  const { vh } = useViewport();
  const camp = (spot: Spot) => (vh < SIDEWAYS ? aside(spot) : spot);
  const fire = camp(FIRE);
  const rocks = camp(ROCKS);
  const atCamp = moment === "idle_camp" || moment === "break_camp";
  const walking = moment === "follow_party" || moment === "mist_roll";
  const after = moment === "roll_result" || moment === "mist_held";
  const clear = atCamp || moment === "follow_party";

  const above = { position: "absolute", inset: 0, transform: `translateY(${-lift}px)`, transition: still || !lift ? "none" : "transform 700ms ease" } as const;
  const passing = still ? "none" : `transform ${WALK_MS}ms linear`;
  // Whoever comes back after the roll does it out of the fog, not down the road.
  const place = ([x, up]: Spot, ms: number) => ({ transform: `translate(${x}px,${vh - up}px)`, transition: still ? "none" : `transform ${after ? 0 : ms}ms linear, opacity 1200ms ease` });
  // The camp stays where it was, so it slides away as you leave it.
  const behind = { transform: `translateY(${atCamp ? 0 : WALKED}px)`, transition: passing };

  return (
    <>
      <WoodsBackdrop clearing={vh - 300} walked={atCamp ? 0 : WALKED} transition={passing}>
        <div style={above}>
          {/* Stamped out as they get up. */}
          <div className={`absolute inset-0 ${moment === "idle_camp" ? "opacity-100" : "opacity-0"}`} style={{ ...behind, transition: still ? "none" : `${passing}, opacity 1600ms ease` }}>
            <div className="absolute h-45 w-41 origin-[50%_84%] -translate-x-1/2 scale-50" style={{ left: `calc(50% + ${fire[0]}px)`, top: vh - fire[1] - 152 }}>
              <Fire motion={!still} />
            </div>
          </div>
          <svg width={1} height={1} className="absolute top-0 left-1/2 overflow-visible">
            {(["third", "mara", "tomas"] as const).map((who) => {
              const friend = friends?.[SEATS.indexOf(who)];
              const { hue, look } = friend ? { hue: voiceHues[friend.place % voiceHues.length]!, look: friend.place } : CAST[who];
              const seen = friends ? Boolean(friend) : clear || (after && sight.includes(who));
              return (
                <g key={who} className={seen ? "opacity-100" : "opacity-0"} style={{ ...place(atCamp ? camp(SPOTS[who].camp) : SPOTS[who][after ? "after" : "ahead"], WALK_MS) }}>
                  <Figure look={look} cloak={voiceColor(hue)} edge={speaking === who ? voiceColor(hue) : placeScene.cutout.party} resting={moment === "idle_camp"} walking={walking && !still} back={walking} />
                </g>
              );
            })}
            {/* You catch your breath behind the rocks, then follow. */}
            <g style={place(atCamp ? camp(YOU[moment === "idle_camp" ? "camp" : "hidden"]) : YOU.road, moment === "break_camp" ? HIDE_MS : 1400)}>
              <Figure look="ghost" edge={placeScene.cutout.me} walking={walking && !still} back={!after} />
            </g>
            <g className={clear ? "opacity-100" : "opacity-0"} style={{ ...behind, transition: still ? "none" : `${passing}, opacity 1200ms ease` }}>
              <Rocks at={[rocks[0], vh - rocks[1]]} />
            </g>
          </svg>
        </div>
      </WoodsBackdrop>
      <Daylight hour={atCamp ? HOURS.camp : HOURS.road} gone={!clear} ms={WALK_MS} />
      <Fog thickness={clear ? "gone" : after && lantern ? "thin" : "thick"} rolling closing={closing} lift={lift} />
    </>
  );
}

/** Big enough to hide behind, if you duck. */
function Rocks({ at: [x, y] }: { at: Spot }) {
  const { stone, soot } = placeScene;
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx={0} cy={0} rx={52} ry={7} fill={soot} fillOpacity={0.4} />
      <path d="M-48 0l5 -22l14 -14l20 3l8 14l4 19z" fill={stone} />
      <path d="M-14 0l6 -26l18 -12l22 8l12 18l3 12z" fill={stone} />
      <path d="M-43 -22l14 -14l20 3l-12 9zM-8 -26l18 -12l22 8l-20 8z" fill={placeScene.glass} />
      <path d="M12 -22l-2 22h-8l-1 -14z" fill={soot} fillOpacity={0.3} />
    </g>
  );
}
