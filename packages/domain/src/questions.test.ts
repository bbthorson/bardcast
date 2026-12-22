import { describe, expect, it } from "vitest";
import type { Chapter, PromptWithAnswers } from "./campaign.js";
import { askedByNarrator } from "./creation.js";
import { myQuestions } from "./questions.js";

const ME = "did:plc:me";
const uri = (key: string) => `at:space/did:web:bardcast.app/app.bardcast.space.campaign/campaign.x/did:web:bardcast.app/dev.antiphony.audio.post/${key}`;
const ask = (key: string, day: number, over: Partial<PromptWithAnswers> = {}) =>
  ({ title: key, audience: [], intent: "story", createdAt: `2026-12-0${day}T00:00:00Z`, antiphonyPromptUri: uri(key), answers: { answered: [], waiting: ["char.me"] }, ...over }) as unknown as PromptWithAnswers;

const asks = (prompts: PromptWithAnswers[], chapters: Chapter[] = [], sent = new Set<string>()) => myQuestions({ prompts, chapters }, ME, "char.me", sent).ask.map((p) => p.title);

describe("what's waiting for a player", () => {
  it("is newest first, without what they've sent or what's for someone else", () => {
    const prompts = [ask("first", 1), ask("sent", 2), ask("theirs", 3, { audience: ["at://char.you"] }), ask("last", 4)];
    expect(asks(prompts, [], new Set([uri("sent")]))).toEqual(["last", "first"]);
  });

  it("drops an older question once its chapter is told", () => {
    const told = [{ status: "ready", createdAt: "2026-12-02T12:00:00Z" }] as unknown as Chapter[];
    expect(asks([ask("old", 1), ask("new", 3)], told)).toEqual(["new"]);
  });
});

describe("a narrator's question", () => {
  it("offers its two options to tap only when it asks them to choose", () => {
    const turn = { question: "Which is it?", attribute: "class" as const, candidates: ["paladin", "ranger"] };
    expect(askedByNarrator({ ...turn, kind: "choose" }).options).toEqual([{ value: "paladin", label: "Paladin" }, { value: "ranger", label: "Ranger" }]);
    expect(askedByNarrator({ ...turn, kind: "ask" }).options).toBeUndefined();
  });
});
