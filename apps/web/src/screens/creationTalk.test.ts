import type { Creation } from "@bardcast/domain";
import { describe, expect, it } from "vitest";
import { followUp, impressionOf, quotedBy, settledAfter } from "./creationTalk.js";

const at = (minute: number) => `2027-01-02T10:0${minute}:00.000Z`;
const turn = (kind: "opener" | "name" | "ask" | "choose", said?: string, minute = 0) =>
  ({ kind, question: "?", askedAt: at(0), prompt: { uri: "at://x", cid: "x" }, ...(said ? { reply: { transcript: said, at: at(minute) }, reading: {} } : {}) }) as unknown as Creation["turns"][number];

const turns = [turn("opener", "I'd find them.", 1), turn("name", "Bramble", 2), turn("ask", "Wake them up.", 3), turn("ask", "Run.", 4), turn("ask")];

describe("the chat a character is made in", () => {
  it("shows one thing with each follow-up, and nothing with the first question or the name", () => {
    expect(turns.map((_, i) => followUp(turns, i)?.shows)).toEqual([undefined, undefined, "in_character", "reply", "your_turn"]);
  });

  it("quotes what a follow-up answers when it isn't right above, and once when it is", () => {
    expect(turns.map((_, i) => quotedBy(turns, i))).toEqual([undefined, undefined, "I'd find them.", "Wake them up.", undefined]);
  });

  it("puts what was settled under the answer that settled it", () => {
    const settled = {
      temperament: { value: "bold", by: "clef", at: at(1) },
      species: { value: "elf", by: "clef", at: at(3) },
      class: { value: "ranger", by: "clef", suggested: true, at: at(3) },
    } as unknown as Creation["settled"];
    expect(settledAfter({ turns, settled }, 1)).toEqual([]);
    expect(settledAfter({ turns, settled }, 2)).toEqual(["Elf"]);
  });

  it("keeps what it made of them on screen, whatever comes out later", () => {
    const settled = { species: { value: "elf", by: "clef", confidence: 0.9, at: at(3) } } as unknown as Creation["settled"];
    expect(impressionOf({ turns, settled })?.trait).toBeNull();
    expect(impressionOf({ turns: turns.slice(0, 1), settled })?.trait?.value).toBe("elf");
  });
});
