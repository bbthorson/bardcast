import { describe, expect, it } from "vitest";
import { LANDS, type LandId } from "./lands.js";
import { pathStarter } from "./path.js";
import { isOnPath } from "./place.js";

describe.each(Object.keys(LANDS) as LandId[])("pathStarter in %s", (land) => {
  it("names whoever's been quiet, and only what's known", () => {
    for (let turn = 0; turn < 20; turn++) {
      expect(pathStarter(land, { name: "Bram", place: "The Lantern", turn })).toContain("Bram");
      expect(pathStarter(land, { name: "Bram", turn })).not.toMatch(/[{}]/);
      expect(pathStarter(land, { turn })).not.toMatch(/[{}]/);
    }
  });
});

describe("isOnPath", () => {
  const told = { status: "ready", visibility: "party", createdAt: "2026-12-23T10:00:00Z" } as const;
  it("is whenever no place is open", () => {
    expect(isOnPath([], [])).toBe(true);
    expect(isOnPath([{}], [])).toBe(true);
    expect(isOnPath([{ openedAt: "2026-12-22T10:00:00Z" }], [])).toBe(false);
    expect(isOnPath([{ openedAt: "2026-12-22T10:00:00Z" }], [told])).toBe(true);
    expect(isOnPath([{ openedAt: "2026-12-24T10:00:00Z" }], [told])).toBe(false);
  });
});
