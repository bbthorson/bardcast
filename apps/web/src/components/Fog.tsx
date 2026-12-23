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
    <div aria-hidden className={closing ? "bc-fog bc-fog-closing" : "bc-fog"} data-rolling={rolling ? thickness !== "gone" : undefined} style={{ position: "fixed", inset: 0, zIndex: -1, overflow: "hidden", pointerEvents: "none" }}>
      <div className="bc-fog-lift bc-fog-banks" style={{ position: "absolute", inset: 0, opacity: SHOWN[thickness] }}>
        <div style={{ position: "absolute", inset: 0, background: scene.smokeVeil, opacity: 0.8 }} />
        {BANKS.map((b, i) => (
          <div
            key={i}
            className="bc-drift"
            style={{ position: "absolute", left: `calc(${b.left} - ${b.size} / 2)`, top: `calc(${b.top} - ${b.size} / 2)`, width: b.size, height: b.size, borderRadius: "50%", background: `radial-gradient(circle, ${b.tint} 0%, transparent 68%)`, opacity: 0.22 }}
          />
        ))}
      </div>
      {/* Whoever it is, a little way off. */}
      <div className="bc-fog-lift" style={{ position: "absolute", left: "calc(50% + 62px)", bottom: lift === undefined ? 92 : lift + 60, opacity: thickness === "thin" ? 1 : 0 }}>
        <div style={{ position: "absolute", left: -84, top: -76, width: 200, height: 200, borderRadius: "50%", background: `radial-gradient(circle, ${placeScene.glow} 0%, transparent 68%)`, opacity: 0.55 }} />
        <div style={{ position: "relative" }}>
          <Lantern lit width={30} />
        </div>
      </div>
    </div>
  );
}
