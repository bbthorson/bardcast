import { useViewport } from "@bardcast/app-kit";
import type { ReactNode } from "react";

/** On a phone held sideways the camp is off to the right, and what's said is to the left of it. */
export const SIDEWAYS = 480;
/** A small phone, with the browser's own bars. */
const SHORT = 620;

/** What there is to read while the fire's still burning, clear of who's sitting at it. */
export function CampWords({ children }: { children: ReactNode }) {
  const { vh } = useViewport();
  return <div className={`flex flex-col gap-2.5 ${vh < SIDEWAYS ? "w-1/2 [&_h1]:text-title" : ""}`}>{children}</div>;
}

/** The quiet thing to do and the lit one: side by side where there's no height to spare. */
export function CampDock({ children }: { children: ReactNode }) {
  const { vh } = useViewport();
  return <div className={vh < SHORT ? "flex items-center gap-2 *:flex-1" : "flex flex-col gap-[inherit] *:self-stretch"}>{children}</div>;
}
