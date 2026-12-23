import { OPENERS } from "@bardcast/domain";
import { describe, expect, it } from "vitest";
import { beatOf, BONUS, CHOICES, COLD_OPEN, DC, lineAt, openingMoment, resultOf, SKIP_FROM, throwDie } from "./demo.js";

const endings = CHOICES.flatMap((c) => [c.success, c.setback]);

describe("the chapter on the home page", () => {
  it("ends every way it can go on the question the mist asks next", () => {
    for (const e of endings) expect(e.lines.at(-1)!.line.endsWith(OPENERS[e.opener])).toBe(true);
  });

  it("leaves the voice in the mist asking, unless they called out to the party", () => {
    for (const c of CHOICES) for (const e of [c.success, c.setback]) expect(e.opener).toBe(c.id === "call" ? "road" : "nobody");
  });

  it("breaks camp, walks, and only then meets the mist", () => {
    expect([...COLD_OPEN.lines.keys()].map(openingMoment)).toEqual(["break_camp", "follow_party", "follow_party", "mist_roll", "mist_roll"]);
  });

  it("offers to skip once it's gone on for four to six seconds", () => {
    const { at } = COLD_OPEN.lines[SKIP_FROM]!;
    expect(at).toBeGreaterThanOrEqual(4);
    expect(at).toBeLessThanOrEqual(6);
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
    expect([0, 4, 5.9, 16].map((s) => lineAt(COLD_OPEN, s))).toEqual([0, 1, 1, 4]);
  });

  it("clears away what was said when the narrator speaks again", () => {
    const who = (now: number) => beatOf(COLD_OPEN, now).map((l) => l.who);
    expect(who(2)).toEqual(["narrator", "mara", "tomas"]);
    expect(who(3)).toEqual(["narrator"]);
    expect(who(-1)).toEqual(["narrator", "voice"]);
    // Nobody has narrated yet: everything so far.
    expect(beatOf(CHOICES.find((c) => c.id === "call")!.success, 0).map((l) => l.who)).toEqual(["tomas"]);
  });

  it("throws a fair die, and can go either way", () => {
    expect([throwDie(() => 0), throwDie(() => 0.9999)]).toEqual([1, 20]);
    expect(resultOf(DC - BONUS)).toEqual({ total: DC, made: true });
    expect(resultOf(DC - BONUS - 1).made).toBe(false);
  });
});
