import type { ReactNode } from "react";

/**
 * What just happened, read out as it appears. `bad` went wrong, `good` worked.
 * On a sheet it's a line of text; straight on the woods, give it a `sheet` of its own.
 */
export function Notice({ tone, sheet = false, className = "", children }: { tone: "good" | "bad"; sheet?: boolean; className?: string; children: ReactNode }) {
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={`${sheet ? "card px-3.5 py-2.5" : ""} ${className}`}>
      <p className={`type-small wrap-anywhere ${tone === "bad" ? "text-on-bad" : "text-on-good"}`}>{children}</p>
    </div>
  );
}
