import { useReducedMotion } from "@bardcast/app-kit";
import { daylight } from "@bardcast/brand";

const SKY = `linear-gradient(to right, ${daylight.sky.map(([tint, at]) => `${tint} ${at * 100}%`).join(", ")})`;
const SUNRISE = 6;
const HEIGHT = 5;

/**
 * The time of day, as a sliver of sky along the top: midnight at both ends, and
 * the moon or the sun where it is now. It's scenery, not how far you've got, so
 * nothing on it is marked or said. It lies on the woods and under the mist, which
 * covers it. `hour` is the story's, never the clock's.
 */
export function Daylight({ hour, gone, ms }: { hour: number; /** Lost in the mist. */ gone: boolean; /** How long it takes to get to `hour`. */ ms: number }) {
  const still = useReducedMotion();
  const passing = still ? "none" : `left ${ms}ms linear, opacity ${ms}ms linear`;
  const up = hour >= SUNRISE;
  return (
    <div aria-hidden className={`bc-daylight pointer-events-none fixed inset-0 -z-1 overflow-hidden ${gone ? "opacity-0" : "opacity-100"}`} data-gone={gone}>
      {/* First light, over the trees. */}
      <div className={`absolute inset-0 ${up ? "opacity-20" : "opacity-5"}`} style={{ background: `linear-gradient(to bottom, ${daylight.dawn}, transparent 70%)`, transition: passing }} />
      <div className="absolute inset-x-0 top-[env(safe-area-inset-top)]" style={{ height: HEIGHT }}>
        <div className="absolute inset-0 opacity-85" style={{ background: SKY }} />
        <div className="absolute" style={{ top: HEIGHT / 2, left: `${(hour / 24) * 100}%`, transition: passing }}>
          {([[daylight.moon, !up], [daylight.sun, up]] as const).map(([tint, shown]) => (
            <div key={tint} className={`absolute -top-2.75 -left-2.75 size-5.5 rounded-full ${shown ? "opacity-100" : "opacity-0"}`} style={{ background: `radial-gradient(circle, ${tint} 0 18%, transparent 68%)`, transition: passing }} />
          ))}
        </div>
      </div>
    </div>
  );
}
