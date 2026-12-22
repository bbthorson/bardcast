import type { Creation } from "@bardcast/domain";
import { describe, expect, it } from "vitest";
import { stillToGo, walked } from "./walkProgress.js";

type Progress = Parameters<typeof walked>[0];
const at = "2026-12-22T20:00:00.000Z";
const being = (over: Partial<Progress> = {}): Progress => ({ status: "talking", turns: [], settled: {}, name: {}, ...over });
const answers = (n: number) => Array.from({ length: n }, () => ({ reply: { at } })) as unknown as Creation["turns"];
const settled = (...keys: string[]) => Object.fromEntries(keys.map((k) => [k, { value: "x", by: "player", at }])) as Creation["settled"];

describe("the walk to the tavern", () => {
  it("starts at the fire", () => {
    expect(walked(being())).toBe(0);
  });

  it("moves for every answer, and further when it settles something", () => {
    const one = walked(being({ turns: answers(1) }));
    const two = walked(being({ turns: answers(2) }));
    const known = walked(being({ turns: answers(2), settled: settled("class") }));
    expect(one).toBeGreaterThan(0);
    expect(two).toBeGreaterThan(one);
    expect(known - two).toBeGreaterThan(two - one);
  });

  it("doesn't reach the door while there's anything left to ask", () => {
    const nearly = being({
      turns: answers(60),
      settled: settled("class", "species", "background", "approach", "loyalty", "speech", "curiosity"),
      name: { confirmed: "Bramble" },
    });
    expect(walked(nearly)).toBeLessThan(1);
    expect(walked({ ...nearly, status: "ready" })).toBe(1);
  });

  it("says where they are in words", () => {
    expect(stillToGo(0)).toMatch(/walk from here/);
    expect(stillToGo(1)).toMatch(/at the door/);
  });
});
