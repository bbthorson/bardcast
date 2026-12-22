import { describe, expect, it } from "vitest";
import { IMPRINT_SPOKES, SealImprint, imprintOf } from "./seal-imprint.js";

/** A tone whose loudness follows `shape` over one second. */
const say = (shape: (t: number) => number, seconds = 1) =>
  Float32Array.from({ length: 8000 * seconds }, (_, i) => Math.sin(i * 0.3) * shape(i / 8000));
const words = (t: number) => 0.3 * Math.abs(Math.sin(t * 9));
const mostDifferent = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));

describe("imprintOf", () => {
  it("presses the shape of what was said", () => {
    const imprint = SealImprint.parse(imprintOf(say(words)));
    expect(imprint).toHaveLength(IMPRINT_SPOKES);
    expect(Math.max(...imprint)).toBe(1);
    expect(Math.min(...imprint)).toBeLessThan(0.4);
    expect(mostDifferent(imprint, imprintOf(say((t) => 0.3 * Math.abs(Math.sin(t * 5))))!)).toBeGreaterThan(0.5);
  });

  it("is the same for a quiet microphone, and with a pause before speaking", () => {
    const imprint = imprintOf(say(words))!;
    expect(mostDifferent(imprint, imprintOf(say((t) => words(t) / 5))!)).toBeLessThan(0.02);
    // The voice starts mid-word here, so the trim is within a window or two of exact.
    expect(mostDifferent(imprint, imprintOf(say((t) => (t < 1 ? 0 : words(t - 1)), 2))!)).toBeLessThan(0.2);
  });

  it("won't press silence or nothing", () => {
    expect(imprintOf(say(() => 0.002))).toBeNull();
    expect(imprintOf(new Float32Array(0))).toBeNull();
  });
});
