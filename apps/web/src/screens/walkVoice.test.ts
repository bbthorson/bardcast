import type { Creation, VoiceProfile } from "@bardcast/domain";
import { describe, expect, it } from "vitest";
import { voiceSoFar, walkVoice } from "./walkVoice.js";

const answer = (words: number, spoken = true) => ({ reply: { ...(spoken ? { uri: "at://x/y/z" } : {}), transcript: "word ".repeat(words) } });
const walk = (over: object = {}) => ({ status: "talking", name: { confirmed: "Bramble" }, turns: [], ...over }) as unknown as Creation;
const voice = (over: object = {}) => ({ consent: true, status: "unlinked", createdAt: "", ...over }) as VoiceProfile;

describe("walkVoice", () => {
  it("asks once, when there's someone to ask about", () => {
    expect(walkVoice(walk({ name: {} }), null, false)).toBe("none");
    expect(walkVoice(walk(), null, false)).toBe("ask");
    expect(walkVoice(walk(), null, true)).toBe("none");
  });
  it("never asks someone who took their voice back", () => {
    expect(walkVoice(walk(), voice({ consent: false }), false)).toBe("none");
  });
  it("builds only when the talking's done and enough was said out loud", () => {
    expect(walkVoice(walk({ turns: [answer(200)] }), voice(), false)).toBe("growing");
    expect(walkVoice(walk({ status: "ready", turns: [answer(200)] }), voice(), false)).toBe("build");
    expect(walkVoice(walk({ status: "ready", turns: [answer(10)] }), voice(), false)).toBe("later");
    expect(walkVoice(walk({ status: "ready", turns: [answer(200, false)] }), voice(), false)).toBe("later");
  });
  it("leaves a voice they already have alone", () => {
    expect(walkVoice(walk({ status: "ready", turns: [answer(200)] }), voice({ status: "ivc" }), false)).toBe("built");
  });
});

describe("voiceSoFar", () => {
  it("counts only what was said out loud", () => {
    expect(voiceSoFar([answer(50), answer(500, false)] as unknown as Creation["turns"])).toContain("20 seconds");
  });
});
