import { describe, expect, it } from "vitest";
import { PLACE_TEMPLATES, PLACE_VIEW, placeIsOver, placeTemplate, PlaceTemplateId, withoutOwnMoment, type Moment } from "./place.js";

describe.each(Object.keys(PLACE_TEMPLATES))("the %s template", (id) => {
  const template = placeTemplate(PlaceTemplateId.parse(id));

  it("has spots with their own ids, and a place to stand for a full set of voices", () => {
    const ids = template.spots.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThan(2);
    expect(template.standing.length).toBeGreaterThanOrEqual(8);
  });

  it("keeps everything inside the scene", () => {
    for (const { x, y } of [...template.pieces, ...template.spots, ...template.spots.map((s) => s.stand), ...template.standing]) {
      expect(x).toBeGreaterThanOrEqual(24);
      expect(x).toBeLessThanOrEqual(PLACE_VIEW.width - 24);
      expect(y).toBeGreaterThanOrEqual(24);
      expect(y).toBeLessThanOrEqual(PLACE_VIEW.height);
    }
  });

  it("leaves room to tap each spot", () => {
    for (const a of template.spots) {
      for (const b of template.spots) {
        if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(48);
      }
    }
  });
});

describe("placeIsOver", () => {
  const openedAt = "2026-12-22T10:00:00Z";
  const told = { status: "ready", visibility: "party", createdAt: "2026-12-23T10:00:00Z" } as const;

  it("ends when a chapter written since it opened reaches the party", () => {
    expect(placeIsOver({ openedAt }, [told])).toBe(true);
    expect(placeIsOver({ openedAt }, [{ ...told, visibility: "dm_draft" }])).toBe(false);
    expect(placeIsOver({ openedAt }, [{ ...told, status: "script_ready" }])).toBe(false);
    expect(placeIsOver({ openedAt }, [{ ...told, createdAt: "2026-12-21T10:00:00Z" }])).toBe(false);
  });

  it("never ends before it opens", () => {
    expect(placeIsOver({}, [told])).toBe(false);
  });
});

describe("withoutOwnMoment", () => {
  const moment = (audience: string[]): Moment => ({ id: "m", spot: "bar", title: "?", audience, heardBy: "party", intent: "story", status: "draft" });
  const party = [
    { id: "char.wren", player: "did:plc:wren" },
    { id: "char.cadoc", player: "did:plc:cadoc" },
  ];

  it("doesn't count a moment that's for everyone", () => {
    expect(withoutOwnMoment({ moments: [moment([]), moment(["char.wren"])] }, party)).toEqual(["char.cadoc"]);
  });

  it("still counts one written before the player brought a character", () => {
    expect(withoutOwnMoment({ moments: [moment(["did:plc:cadoc"]), moment(["char.wren"])] }, party)).toEqual([]);
  });
});
