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
    <div aria-hidden className="bc-daylight" data-gone={gone} style={{ position: "fixed", inset: 0, zIndex: -1, overflow: "hidden", pointerEvents: "none", opacity: gone ? 0 : 1 }}>
      {/* First light, over the trees. */}
      <div style={{ position: "absolute", inset: 0, background: `linear-gradient(to bottom, ${daylight.dawn}, transparent 70%)`, opacity: up ? 0.2 : 0.05, transition: passing }} />
      <div style={{ position: "absolute", top: "env(safe-area-inset-top)", left: 0, right: 0, height: HEIGHT }}>
        <div style={{ position: "absolute", inset: 0, background: SKY, opacity: 0.85 }} />
        <div style={{ position: "absolute", top: HEIGHT / 2, left: `${(hour / 24) * 100}%`, transition: passing }}>
          {([[daylight.moon, !up], [daylight.sun, up]] as const).map(([tint, shown]) => (
            <div key={tint} style={{ position: "absolute", left: -11, top: -11, width: 22, height: 22, borderRadius: "50%", background: `radial-gradient(circle, ${tint} 0 18%, transparent 68%)`, opacity: shown ? 1 : 0, transition: passing }} />
          ))}
        </div>
      </div>
    </div>
  );
}
