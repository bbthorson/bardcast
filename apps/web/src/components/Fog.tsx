import { placeScene, scene } from "@bardcast/brand";
import { Lantern } from "./Lantern.js";

/** Banks of it, all over, a little different each. */
const BANKS = Array.from({ length: 12 }, (_, i) => ({
  left: `${[8, 88, 46, 24, 72][i % 5]!}%`,
  top: `${Math.floor(i / 2) * 20}%`,
  size: `max(${70 + ((i * 17) % 40)}vw, ${300 + ((i * 53) % 160)}px)`,
  tint: scene.smokeBanks[i % 2]!,
}));

/** How much you can see: nothing, somebody's lantern, or the road. */
export type Thickness = "thick" | "thin" | "gone";
const SHOWN: Record<Thickness, number> = { thick: 1, thin: 0.72, gone: 0 };

/** The mist over the road (docs/arrival.md). It lies on the woods and under the page. `closing`, it comes in as you watch. */
export function Fog({ thickness, closing = false, rolling = false, lift }: { thickness: Thickness; closing?: boolean; /** When it thickens, it creeps in from the edges of the screen. */ rolling?: boolean; /** How far up the lantern is, over whatever is at the foot of the screen. */ lift?: number }) {
  return (
    <div aria-hidden className={`pointer-events-none fixed inset-0 -z-1 overflow-hidden ${closing ? "bc-fog bc-fog-closing" : "bc-fog"}`} data-rolling={rolling ? thickness !== "gone" : undefined}>
      <div className="bc-fog-lift bc-fog-banks absolute inset-0" style={{ opacity: SHOWN[thickness] }}>
        <div className="absolute inset-0 opacity-80" style={{ background: scene.smokeVeil }} />
        {BANKS.map((b, i) => (
          <div
            key={i}
            className="bc-drift absolute rounded-full opacity-22"
            style={{ left: `calc(${b.left} - ${b.size} / 2)`, top: `calc(${b.top} - ${b.size} / 2)`, width: b.size, height: b.size, background: `radial-gradient(circle, ${b.tint} 0%, transparent 68%)` }}
          />
        ))}
      </div>
      {/* Whoever it is, a little way off. */}
      <div className={`bc-fog-lift absolute left-[calc(50%+--spacing(15.5))] ${thickness === "thin" ? "opacity-100" : "opacity-0"}`} style={{ bottom: lift === undefined ? 92 : lift + 60 }}>
        <div className="absolute -top-19 -left-21 size-50 rounded-full opacity-55" style={{ background: `radial-gradient(circle, ${placeScene.glow} 0%, transparent 68%)` }} />
        <div className="relative">
          <Lantern lit width={30} />
        </div>
      </div>
    </div>
  );
}
