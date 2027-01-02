import { describe, expect, it } from "vitest";
import { followUpShows, lessonInChat } from "./lessons.js";

const chat = (over: Partial<Parameters<typeof lessonInChat>[0]>) => lessonInChat({ learned: new Set(), saying: "path", hasCharacter: true, othersSpoke: true, ...over });

describe("lessons", () => {
  it("shows one new thing with each follow-up", () => {
    expect([1, 2, 3, 4].map(followUpShows)).toEqual(["in_character", "reply", "your_turn", "your_turn"]);
  });

  it("teaches in the chat what making a character skipped, one at a time", () => {
    expect(chat({})).toBe("in_character");
    expect(chat({ learned: new Set(["in_character"]) })).toBe("reply");
    expect(chat({ learned: new Set(["in_character"]), othersSpoke: false })).toBeNull();
    expect(chat({ learned: new Set(["in_character", "reply"]) })).toBeNull();
  });

  it("explains a question from the DM the first time one's up", () => {
    expect(chat({ saying: "turn" })).toBe("your_turn");
    expect(chat({ saying: "turn", learned: new Set(["your_turn"]) })).toBeNull();
  });

  it("says nothing over a secret, or to somebody with nobody to play", () => {
    expect(chat({ saying: "secret" })).toBeNull();
    expect(chat({ hasCharacter: false })).toBeNull();
  });
});
