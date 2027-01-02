import { voiceColor } from "@bardcast/brand";
import { useCallback, useState, type ReactNode, type Ref } from "react";

/**
 * A screen the story plays out on (docs/ui.md, "The stage"): a see-through bar,
 * what's being said, the world showing between, and whatever you can do at the
 * very bottom. What's said fades out before it reaches either edge.
 */
export function Stage({ bar, dock, dockRef, storyRef, children }: { bar: ReactNode; dock: ReactNode; /** From `useDock`, so whoever's standing there can stand above it. */ dockRef: Ref<HTMLDivElement>; storyRef?: Ref<HTMLDivElement>; children: ReactNode }) {
  return (
    <div className="bc-stage mx-auto flex w-full max-w-reading flex-col text-shadow-ground">
      {bar}
      <div ref={storyRef} tabIndex={-1} className="bc-story flex flex-col gap-3.5 outline-none">
        {children}
      </div>
      <div ref={dockRef} className="bc-dock flex flex-none flex-col">
        {dock}
      </div>
    </div>
  );
}

/** How tall the dock is just now. */
export function useDock(): [(el: HTMLElement | null) => (() => void) | undefined, number] {
  const [height, setHeight] = useState(0);
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return undefined;
    const seen = new ResizeObserver(() => setHeight(el.offsetHeight));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, height];
}

/** Under what's said by nobody in particular: dark enough to lift it off the trees, and not a card. */
export const smoked = "rounded-card bg-wash-behind px-4 py-3";

/** The world talking: down the middle, on smoked glass, and it comes down from above. */
export function Narration({ children }: { children: ReactNode }) {
  return (
    <p className={`bc-from-above ${smoked} text-center font-display text-told text-pretty text-on`}>
      {children}
    </p>
  );
}

/** A person talking, or doing something: you on the right, everyone else on the left. */
export function Speech({ who, hue, sound = (name) => name, children }: { who: "you" | (string & {}); /** Their voice's colour. */ hue?: number; /** To play it: put round their name. */ sound?: (name: ReactNode) => ReactNode; children: ReactNode }) {
  const you = who === "you";
  return (
    <div
      className={`max-w-[84%] rounded-card px-3.5 pt-2.5 pb-3 shadow-card ${you ? "bc-from-right self-end border border-ground-faint bg-ground-raised text-words text-shadow-none" : "bc-from-left self-start surface-sheet"}`}
    >
      {sound(
        <p className="mb-0.5 text-note font-semibold text-on-dim" style={{ color: hue === undefined ? undefined : voiceColor(hue, you ? "ground" : "sheet") }}>
          {you ? "You" : who}
        </p>,
      )}
      <p className="font-display text-said text-pretty wrap-anywhere">{children}</p>
    </div>
  );
}

/** A quiet word about how the game works, or what happens to something. */
export function Aside({ children }: { children: ReactNode }) {
  return <p className="text-center type-small text-pretty text-on">{children}</p>;
}
