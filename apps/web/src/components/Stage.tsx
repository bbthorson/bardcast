import { color, font, on, shadow, shape, texture, ground, voiceColor, wash } from "@bardcast/brand";
import { useCallback, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { pageWidth } from "@bardcast/app-kit";
import { styles } from "../ui.js";

/**
 * A screen the story plays out on (docs/ui.md, "The stage"): a see-through bar,
 * what's being said, the world showing between, and whatever you can do at the
 * very bottom. What's said fades out before it reaches either edge.
 */
export function Stage({ bar, dock, dockRef, storyRef, children }: { bar: ReactNode; dock: ReactNode; /** From `useDock`, so whoever's standing there can stand above it. */ dockRef: Ref<HTMLDivElement>; storyRef?: Ref<HTMLDivElement>; children: ReactNode }) {
  return (
    <div className="bc-stage" style={{ display: "flex", flexDirection: "column", width: "100%", maxWidth: pageWidth.reading, margin: "0 auto", boxSizing: "border-box", textShadow: shadow.text }}>
      {bar}
      <div ref={storyRef} tabIndex={-1} className="bc-story" style={{ flex: "1 0 0", outline: "none", padding: "16px 20px 32px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 14 }}>
        {children}
      </div>
      <div ref={dockRef} style={{ flex: "none", padding: "0 20px calc(16px + env(safe-area-inset-bottom))", display: "flex", flexDirection: "column", gap: 10 }}>
        {dock}
      </div>
    </div>
  );
}

/** How tall the dock is just now. */
export function useDock(): [(el: HTMLDivElement | null) => (() => void) | undefined, number] {
  const [height, setHeight] = useState(0);
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el) return undefined;
    const seen = new ResizeObserver(() => setHeight(el.offsetHeight));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, height];
}

/** Under what's said by nobody in particular: dark enough to lift it off the woods, and not a card. */
export const smoked: CSSProperties = { background: wash.room, borderRadius: shape.radius.card, padding: "12px 16px" };

/** The world talking: down the middle, on smoked glass, and it comes down from above. */
export function Narration({ children }: { children: ReactNode }) {
  return (
    <p className="bc-from-above" style={{ fontFamily: font.display, fontSize: 19, lineHeight: 1.4, margin: 0, ...smoked, textAlign: "center", color: on.text, textWrap: "pretty" }}>
      {children}
    </p>
  );
}

/** A person talking, or doing something: you on the right, everyone else on the left. */
export function Speech({ who, hue, children }: { who: "you" | (string & {}); /** Their voice's colour. */ hue?: number; children: ReactNode }) {
  const you = who === "you";
  return (
    <div
      className={you ? "bc-from-right" : "bc-from-left"}
      style={{
        alignSelf: you ? "flex-end" : "flex-start",
        maxWidth: "84%",
        boxSizing: "border-box",
        padding: "10px 14px 12px",
        borderRadius: shape.radius.card,
        boxShadow: shadow.card,
        ...(you ? { background: color.feltRaised, border: `1px solid ${color.feltWorn}`, color: color.chalk, textShadow: "none" } : { ...texture.vellum, ...ground.vellum }),
      }}
    >
      <p style={{ fontSize: 13, fontWeight: 600, margin: "0 0 2px", color: hue !== undefined ? voiceColor(hue, you ? "felt" : "vellum") : on.dim }}>{you ? "You" : who}</p>
      <p style={{ fontFamily: font.display, fontSize: 18, lineHeight: 1.35, margin: 0, overflowWrap: "anywhere", textWrap: "pretty" }}>{children}</p>
    </div>
  );
}

/** A quiet word about how the game works, or what happens to something. */
export function Aside({ children }: { children: ReactNode }) {
  return <p style={{ ...styles.small, color: on.text, textAlign: "center", textWrap: "pretty" }}>{children}</p>;
}
