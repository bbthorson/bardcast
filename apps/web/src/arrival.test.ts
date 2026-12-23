import { describe, expect, it } from "vitest";
import { arrivalFor } from "./arrival.js";
import type { CreationView } from "@bardcast/domain";

const NOW = Date.parse("2026-12-22T20:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

function creation(id: string, { status = "talking", answered = true, days = 1 } = {}): CreationView {
  return { id, next: { kind: "wait" }, creation: { status, updatedAt: daysAgo(days), turns: answered ? [{ reply: {} }] : [] } } as unknown as CreationView;
}
const at = (over: Partial<Parameters<typeof arrivalFor>[0]>) => arrivalFor({ creations: [], hasCharacter: false, campaignIds: [], lastCampaign: null, now: NOW, ...over });

describe("where the smoke clears", () => {
  it("makes a character for someone new", () => {
    expect(at({})).toEqual({ to: "new-character" });
  });

  it("goes back to the newest half-made character, ahead of a campaign", () => {
    const creations = [creation("old", { days: 3 }), creation("new")];
    expect(at({ creations, campaignIds: ["a"] })).toEqual({ to: "creation", id: "new" });
  });

  it("goes to the last campaign opened here", () => {
    expect(at({ campaignIds: ["a", "b"], lastCampaign: "b" })).toEqual({ to: "campaign", id: "b" });
  });

  it("goes to a campaign they're still in when the last one is gone", () => {
    expect(at({ campaignIds: ["a"], lastCampaign: "gone" })).toEqual({ to: "campaign", id: "a" });
  });

  it("doesn't let a forgotten or untouched character hold up a campaign", () => {
    const creations = [creation("stale", { days: 40 }), creation("blank", { answered: false })];
    expect(at({ creations, campaignIds: ["a"] })).toEqual({ to: "campaign", id: "a" });
  });

  it("reuses an untouched character instead of starting another", () => {
    expect(at({ creations: [creation("blank", { answered: false })] })).toEqual({ to: "creation", id: "blank" });
  });

  it("doesn't send someone who brought a character in on the walk", () => {
    expect(at({ hasCharacter: true })).toEqual({ to: "home" });
  });

  it("leaves someone with a finished character and no campaign at home", () => {
    expect(at({ creations: [creation("done", { status: "confirmed" }), creation("blank", { answered: false })], hasCharacter: true })).toEqual({ to: "home" });
  });
});
