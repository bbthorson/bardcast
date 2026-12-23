import { expect, it } from "vitest";
import { firstImpression } from "./first-impression.js";
import type { Creation } from "./creation.js";

const at = "2026-12-23T00:00:00.000Z";
const turn = (transcript?: string, read = true) => ({ kind: "opener", question: "?", ...(transcript ? { reply: { transcript, at } } : {}), ...(transcript && read ? { reading: {} } : {}) });
const made = (turns: unknown[], settled: unknown = {}) => firstImpression({ turns, settled } as Pick<Creation, "turns" | "settled">);
const said = "I check the locks twice. Then I sit up anyway.";

it("greets them with something they said and the clearest thing it says about who they are", () => {
  const settled = { class: { value: "rogue", by: "clef", confidence: 0.95, at }, temperament: { value: "cautious", by: "clef", confidence: 0.8, at }, speech: { value: "wry", by: "clef", confidence: 0.7, at } };
  expect(made([turn(said), turn()], settled)).toMatchObject({ quote: "I check the locks twice.", trait: { attribute: "temperament", value: "cautious", line: expect.stringContaining("stays awake") } });
});

it("doesn't claim to know what wasn't clear, or what they picked themselves", () => {
  expect(made([turn(said), turn()])).toEqual({ quote: "I check the locks twice.", trait: null });
  expect(made([turn(said)], { class: { value: "rogue", by: "player", at } })?.trait).toBeNull();
});

it("waits for the answer to be read, and is gone once they've walked on", () => {
  expect(made([turn()])).toBeNull();
  expect(made([turn(said, false)])).toBeNull();
  expect(made([turn(said), turn("Rowan")])).toBeNull();
});
