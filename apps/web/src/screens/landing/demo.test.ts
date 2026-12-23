import { OPENERS } from "@bardcast/domain";
import { describe, expect, it } from "vitest";
import { BONUS, CHOICES, COLD_OPEN, DC, lineAt, resultOf, throwDie } from "./demo.js";

const endings = CHOICES.flatMap((c) => [c.success, c.setback]);

describe("the chapter on the home page", () => {
  it("ends every way it can go on the question the mist asks next", () => {
    for (const e of endings) expect(e.lines.at(-1)!.line.endsWith(OPENERS[e.opener])).toBe(true);
  });

  it("gets to your turn in twenty seconds, with every line in order and in time", () => {
    expect(COLD_OPEN.seconds).toBeLessThanOrEqual(20);
    for (const { lines, seconds } of [COLD_OPEN, ...endings]) {
      expect(lines[0]!.at).toBe(0);
      expect(lines.map((l) => l.at)).toEqual(lines.map((l) => l.at).sort((a, b) => a - b));
      expect(lines.at(-1)!.at).toBeLessThan(seconds);
    }
  });

  it("knows which line is being said", () => {
    expect([0, 5, 7.9, 19].map((s) => lineAt(COLD_OPEN, s))).toEqual([0, 1, 1, 4]);
  });

  it("throws a fair die, and can go either way", () => {
    expect([throwDie(() => 0), throwDie(() => 0.9999)]).toEqual([1, 20]);
    expect(resultOf(DC - BONUS)).toEqual({ total: DC, made: true });
    expect(resultOf(DC - BONUS - 1).made).toBe(false);
  });
});
