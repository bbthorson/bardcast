import { describe, expect, it } from "vitest";
import { Chapter, Prompt, ScriptLine } from "./campaign.js";

describe("Prompt", () => {
  const draft = { campaign: "at://campaign.thornwood", title: "A scar you carry", createdAt: "2026-10-11T00:00:00Z" };
  const uri = "at:space/did:web:bardcast.app/app.bardcast.space.campaign/campaign.thornwood/did:web:bardcast.app/dev.antiphony.audio.post/p1";

  it("is valid unpublished, or published with both its uri and CID", () => {
    expect(Prompt.safeParse(draft).success).toBe(true);
    expect(Prompt.safeParse({ ...draft, antiphonyPromptUri: uri, antiphonyPromptCid: "bafyprompt" }).success).toBe(true);
  });

  it("refuses a published uri without its CID, since no reply could name it", () => {
    expect(Prompt.safeParse({ ...draft, antiphonyPromptUri: uri }).success).toBe(false);
    expect(Prompt.safeParse({ ...draft, antiphonyPromptCid: "bafyprompt" }).success).toBe(false);
    expect(Prompt.safeParse({ ...draft, antiphonyPromptUri: uri, antiphonyPromptCid: "" }).success).toBe(false);
  });
});

describe("Chapter & ScriptLine", () => {
  it("supports script_ready, visibility, sourcePrompts, timings, durationMs, pendingActions, and musicCue", () => {
    const cue = ScriptLine.safeParse({
      speaker: "narrator",
      text: "[music: travel]",
      spoken: false,
      pauseAfterMs: 2500,
      musicCue: "travel",
    });
    expect(cue.success).toBe(true);

    const parsed = Chapter.safeParse({
      campaign: "at://campaign.thornwood",
      index: 1,
      title: "The Bridge in Rain",
      status: "script_ready",
      visibility: "dm_draft",
      sourcePrompts: ["at://prompt/1"],
      durationMs: 4250,
      timings: [
        { index: 0, speaker: "narrator", spoken: true, startMs: 0, endMs: 1750, characterCount: 28 },
        { index: 1, speaker: "narrator", spoken: false, startMs: 1750, endMs: 4250, characterCount: 0 },
      ],
      script: [
        { speaker: "narrator", text: "Rain hammers the timber rail." },
        { speaker: "narrator", text: "[music: travel]", spoken: false, pauseAfterMs: 2500, musicCue: "travel" },
      ],
      pendingActions: [
        {
          beat: 0,
          actor: "at://char.wren",
          kind: "check",
          label: "char.wren: cross the slick beams",
          effects: [],
        },
      ],
      createdAt: "2026-12-22T00:00:00Z",
    });
    expect(parsed.success).toBe(true);
  });
});
