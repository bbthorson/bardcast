import { useReducedMotion } from "@bardcast/app-kit";
import { color, font, placeScene, scene, shadow } from "@bardcast/brand";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { Pose } from "./components/place/Figure.js";
import { party } from "./fixtures/gawain.js";
import { useSmoke } from "./smoke.js";

/** Banks of smoke across the screen, bottom to top: mostly plain, with the party's voices in it. */
const BANKS = Array.from({ length: 16 }, (_, i) => ({
  left: `${[10, 52, 90, 28, 74][i % 5]!}%`,
  top: `${104 - Math.floor(i / 2) * 15}%`,
  size: `max(${84 + ((i * 13) % 40)}vw, ${340 + ((i * 53) % 160)}px)`,
  tint: i % 4 === 1 ? scene.smoke(party[(i >> 2) % party.length]!.hue) : scene.smokeBanks[i % 3 ? 0 : 1],
  late: `${(i % 8) * 45}ms`,
}));

/** Covers whatever is on screen while signing in is between two pages. See smoke.ts. */
export function SmokeVeil() {
  const smoke = useSmoke();
  // On top of everything, even the sign-in dialog, which is above any z-index.
  const onTop = useCallback((el: HTMLDivElement | null) => {
    if (el && !el.matches(":popover-open")) el.showPopover();
  }, []);
  if (smoke === "clear") return null;
  return (
    <div ref={onTop} popover="manual" className="bc-veil" data-smoke={smoke}>
      <div aria-hidden className="bc-veil-ground" style={{ position: "absolute", inset: 0, background: scene.smokeVeil }} />
      {BANKS.map((b, i) => (
        <div
          key={i}
          aria-hidden
          className="bc-veil-bank"
          style={
            {
              position: "absolute",
              left: `calc(${b.left} - ${b.size} / 2)`,
              top: `calc(${b.top} - ${b.size} / 2)`,
              width: b.size,
              height: b.size,
              borderRadius: "50%",
              background: `radial-gradient(circle, ${b.tint} 0%, transparent 68%)`,
              opacity: 0.75,
              "--late": b.late,
            } as CSSProperties
          }
        />
      ))}
      {smoke === "rising" && <Leaving />}
    </div>
  );
}

/** Someone who isn't anyone yet, walking up into the smoke. */
function Leaving() {
  const still = useReducedMotion();
  const [k, setK] = useState(0);
  useEffect(() => {
    if (still) return;
    const start = performance.now();
    let raf = requestAnimationFrame(function step(t) {
      const next = Math.min(1, Math.max(0, (t - start) / 1250));
      setK(next);
      if (next < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [still]);
  return (
    <>
      <p role="status" style={{ position: "absolute", left: 24, right: 24, top: "26%", margin: 0, textAlign: "center", textWrap: "balance", fontFamily: font.display, fontSize: 24, lineHeight: 1.25, color: color.chalk, textShadow: shadow.text }}>
        Off to check it's you
      </p>
      <svg aria-hidden width={1} height={1} style={{ position: "absolute", left: "50%", top: "76%", overflow: "visible", transform: `translateY(${(-190 * k).toFixed(1)}px)`, opacity: 1 - Math.max(0, (k - 0.6) / 0.4) }}>
        <Pose look="ghost" edge={placeScene.cutout.me} back={!still} step={Math.floor(k * 11)} />
      </svg>
    </>
  );
}
