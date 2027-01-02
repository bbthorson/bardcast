import { evaluateParty, type CharacterSignal, type VoiceProfile } from "@bardcast/domain";
import { describe, expect, it } from "vitest";
import { voiceWanted } from "./AskForVoice.js";

const who = (answers: number, voice?: Partial<VoiceProfile>) =>
  ({ behavior: { modelRef: null, exemplars: Array.from({ length: answers }, () => "Hm."), sourceReplies: [], updatedAt: "" }, ...(voice ? { voice: { status: "ivc", consent: true, createdAt: "", ...voice } } : {}) }) as CharacterSignal;
const party = (wren: CharacterSignal, bram: CharacterSignal) => evaluateParty({ wren, bram }, { minConfidentTraits: 0, minTraitConfidence: 60, minBehaviorExemplars: 1, requireVoice: true });

describe("when to ask for a voice", () => {
  it("waits until voices are all an episode needs", () => {
    expect(voiceWanted(party(who(0), who(0)), "wren")).toBe(false);
    expect(voiceWanted(party(who(1), who(0)), "wren")).toBe(false);
    expect(voiceWanted(party(who(1), who(1)), "wren")).toBe(true);
  });

  it("takes no for an answer, and lets the episode go on", () => {
    const both = party(who(1, {}), who(1, { status: "unlinked", consent: false }));
    expect(voiceWanted(both, "bram")).toBe(false);
    expect(both.ready).toBe(true);
  });

  it("asks only whoever hasn't got one", () => {
    expect(voiceWanted(party(who(1, {}), who(1)), "wren")).toBe(false);
    expect(voiceWanted(party(who(1, {}), who(1)), "bram")).toBe(true);
    expect(voiceWanted(party(who(1), who(1)), undefined)).toBe(false);
    expect(voiceWanted(null, "wren")).toBe(false);
  });
});
