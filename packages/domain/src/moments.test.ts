import { describe, expect, it } from "vitest";
import { PromptIntent } from "./campaign.js";
import { MOMENT_LIBRARY, pickMoment } from "./moments.js";
import { Moment, PlaceTemplateId } from "./place.js";

describe("the moment library", () => {
  it("holds only moments that can be asked as they are", () => {
    expect(new Set(MOMENT_LIBRARY.map((m) => m.title)).size).toBe(MOMENT_LIBRARY.length);
    for (const { title, scene } of MOMENT_LIBRARY) {
      expect(Moment.safeParse({ id: "m", spot: "bar", status: "draft", title, scene }).success).toBe(true);
      expect(title.split(" ").length).toBeLessThanOrEqual(25);
    }
  });

  it.each(PromptIntent.options)("has a few for %s that work anywhere, and one for each place", (draws) => {
    const all = MOMENT_LIBRARY.filter((m) => m.draws === draws);
    expect(all.filter((m) => !m.places).length).toBeGreaterThanOrEqual(3);
    for (const place of PlaceTemplateId.options) expect(all.some((m) => m.places?.includes(place))).toBe(true);
  });
});

describe("pickMoment", () => {
  it("prefers one written for the place, and never offers it elsewhere", () => {
    expect(pickMoment({ draws: "voice", place: "camp", asked: new Set() }).places).toEqual(["camp"]);
    expect(pickMoment({ draws: "voice", asked: new Set() }).places).toBeUndefined();
  });

  it("goes through everything that fits before repeating", () => {
    const asked = new Set<string>();
    const fits = MOMENT_LIBRARY.filter((m) => m.draws === "story" && (!m.places || m.places.includes("tavern"))).length;
    for (let i = 0; i < fits; i++) asked.add(pickMoment({ draws: "story", place: "tavern", asked }).title);
    expect(asked.size).toBe(fits);
    expect(asked.has(pickMoment({ draws: "story", place: "tavern", asked }).title)).toBe(true);
  });
});
