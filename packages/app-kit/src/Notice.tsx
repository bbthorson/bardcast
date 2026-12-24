import type { CSSProperties, ReactNode } from "react";

/**
 * What just happened, read out as it appears. `bad` went wrong, `good` worked.
 * On a sheet it's a line of text; straight on the woods, give it a `sheet` of its own.
 */
export function Notice({ tone, sheet = false, style, children }: { tone: "good" | "bad"; sheet?: boolean; style?: CSSProperties; children: ReactNode }) {
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={sheet ? "rounded-card surface-vellum px-3.5 py-2.5 shadow-card" : undefined} style={style}>
      <p className={`type-small wrap-anywhere ${tone === "bad" ? "text-on-bad" : "text-on-good"}`}>{children}</p>
    </div>
  );
}
