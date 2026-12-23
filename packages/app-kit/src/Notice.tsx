import { on } from "@bardcast/brand";
import type { CSSProperties, ReactNode } from "react";
import { card } from "./surfaces.js";
import { text } from "./text.js";

/**
 * What just happened, read out as it appears. `bad` went wrong, `good` worked.
 * On a sheet it's a line of text; straight on the woods, give it a `sheet` of its own.
 */
export function Notice({ tone, sheet = false, style, children }: { tone: "good" | "bad"; sheet?: boolean; style?: CSSProperties; children: ReactNode }) {
  return (
    <div role={tone === "bad" ? "alert" : "status"} style={sheet ? { ...card, padding: "10px 14px", ...style } : style}>
      <p style={{ ...text.small, color: on[tone], overflowWrap: "anywhere" }}>{children}</p>
    </div>
  );
}
