import { trailX } from "@bardcast/app-kit";
import { describe, expect, it } from "vitest";
import { party } from "../../fixtures/gawain.js";
import { beatAt, cardShown, clockOf, planWalk, travelled } from "./path.js";
import { CHOICES, EPISODE } from "./story.js";

const walk = planWalk(4);

describe("the walk up the home page", () => {
  it("holds the party still at every stop, and only there", () => {
    for (const s of walk.stops) {
      expect(travelled(walk, s.from)).toBe(s.up);
      expect(travelled(walk, (s.from + s.to) / 2)).toBe(s.up);
      expect(travelled(walk, s.to)).toBe(s.up);
      expect(travelled(walk, s.to + 10)).toBe(s.up + 10);
    }
  });

  it("starts at the fire and ends at the top", () => {
    expect(travelled(walk, 0)).toBe(0);
    expect(travelled(walk, walk.end)).toBe(walk.length);
    expect(trailX(walk, 0)).toBeCloseTo(0);
    expect(trailX(walk, walk.length)).toBeCloseTo(0);
  });

  it("never shows two cards at once", () => {
    for (let s = 0; s <= walk.end; s += 5) expect(walk.stops.filter((stop) => cardShown(stop, s) > 0).length).toBeLessThan(2);
  });

  it("tells the whole choice by scrolling alone, while its card is fully up", () => {
    const stop = walk.stops[0]!;
    expect(beatAt(stop, stop.from)).toBe(0);
    expect(beatAt(stop, stop.from + 160)).toBe(1);
    expect(beatAt(stop, stop.to)).toBe(2);
    expect(cardShown(stop, stop.to)).toBe(1);
  });

  it("reads the clock across midnight", () => {
    expect([20, 23.99, 24.5, 30.5, 44].map(clockOf)).toEqual(["Thu 8:00 pm", "Fri 12:00 am", "Fri 12:30 am", "Fri 6:30 am", "Fri 8:00 pm"]);
  });
});

describe("the story", () => {
  it("only has people from the sample party in it", () => {
    const known = new Set([...party.map((p) => p.id), "narrator"]);
    for (const { who } of [...CHOICES, ...EPISODE.lines]) expect(known).toContain(who);
  });

  it("puts every answer in the episode word for word", () => {
    for (const c of CHOICES) expect(EPISODE.lines.some((l) => l.who === c.who && l.line === `“${c.says}”`)).toBe(true);
  });
});
