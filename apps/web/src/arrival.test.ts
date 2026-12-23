import { OPENERS, type CreationView, type OpenerId } from "@bardcast/domain";
import { describe, expect, it } from "vitest";
import { arrivalFor } from "./arrival.js";

const creation = (id: string, updatedAt: string, status = "talking") => ({ id, next: { kind: "wait" }, creation: { status, updatedAt, turns: [] } }) as unknown as CreationView;
const at = (over: Partial<Parameters<typeof arrivalFor>[0]>) => arrivalFor({ creations: [], hasCharacter: false, hasCampaign: false, ...over });
const halfMade = [creation("old", "2026-12-01T00:00:00.000Z"), creation("new", "2026-12-20T00:00:00.000Z")];

describe("where the smoke clears", () => {
  it("makes a character for someone new", () => {
    expect(at({})).toEqual({ to: "new-character" });
  });

  it("goes back to the newest half-made character when there's nothing else", () => {
    expect(at({ creations: halfMade })).toEqual({ to: "creation", id: "new" });
  });

  it("takes an answer from the mist to a new character, even for someone who has one", () => {
    const asked = (id: string, opener: OpenerId, reply?: object) =>
      ({ ...creation(id, "2026-12-20T00:00:00.000Z"), creation: { status: "talking", updatedAt: "2026-12-20T00:00:00.000Z", turns: [{ question: OPENERS[opener], reply }] } }) as unknown as CreationView;
    expect(at({ answered: "nobody", hasCharacter: true, hasCampaign: true })).toEqual({ to: "new-character" });
    expect(at({ answered: "nobody", creations: [asked("half", "nobody", {})] })).toEqual({ to: "new-character" });
    // One that's waiting for this very answer gets it. One that asked something else doesn't.
    expect(at({ answered: "road", creations: [asked("other", "nobody"), asked("same", "road")] })).toEqual({ to: "creation", id: "same" });
    expect(at({ answered: "road", creations: [asked("other", "nobody")] })).toEqual({ to: "new-character" });
  });

  it("is the tavern for anyone with a character or a campaign, half-made one or not", () => {
    expect(at({ hasCharacter: true })).toEqual({ to: "home" });
    expect(at({ hasCampaign: true })).toEqual({ to: "home" });
    expect(at({ hasCampaign: true, creations: halfMade })).toEqual({ to: "home" });
  });
});
