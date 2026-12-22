import { describe, expect, it } from "vitest";
import type { Prompt } from "./campaign.js";
import { episodeMessage, questionMessage } from "./links.js";

const uri = "at:space/did:web:bardcast.app/app.bardcast.space.campaign/campaign.x/did:plc:alicealicealicealicealic/dev.antiphony.audio.post/3kabc";
const prompt = { title: "Who's there?", audience: [], heardBy: "dm", antiphonyPromptUri: uri } as unknown as Prompt;

describe("messages for the group chat", () => {
  it("links to the question itself", () => {
    expect(questionMessage("campaign.x", "Vigil", prompt)).toEqual({ text: "Vigil: “Who's there?” Answer out loud here:", path: "/campaigns/campaign.x?question=3kabc" });
  });

  it("won't share a question put privately to one player", () => {
    const toOne = { ...prompt, audience: ["at://char.wren"] } as Prompt;
    expect(questionMessage("campaign.x", "Vigil", toOne)).toBeNull();
    expect(questionMessage("campaign.x", "Vigil", { ...toOne, heardBy: "party" })).not.toBeNull();
  });

  it("links to the episode", () => {
    expect(episodeMessage("campaign.x", "Vigil", { index: 3, title: "Snow" }).path).toBe("/campaigns/campaign.x?episode=3");
  });
});
