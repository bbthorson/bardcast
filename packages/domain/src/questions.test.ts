import { describe, expect, it } from "vitest";
import type { Chapter, PromptWithAnswers } from "./campaign.js";
import { askedByNarrator } from "./creation.js";
import { myQuestions, waitingAcross } from "./questions.js";

const ME = "did:plc:me";
const uri = (key: string) => `at:space/did:web:bardcast.app/app.bardcast.space.campaign/campaign.x/did:web:bardcast.app/dev.antiphony.audio.post/${key}`;
const ask = (key: string, day: number, over: Partial<PromptWithAnswers> = {}) =>
  ({ title: key, audience: [], intent: "story", createdAt: `2026-12-0${day}T00:00:00Z`, antiphonyPromptUri: uri(key), answers: { answered: [], waiting: ["char.me"] }, ...over }) as unknown as PromptWithAnswers;
const table = (id: string, prompts: PromptWithAnswers[], chapters: Chapter[] = []) => ({ id, character: { id: "char.me" }, prompts, chapters });
const keys = (list: { prompt: PromptWithAnswers }[]) => list.map((w) => w.prompt.title);

describe("what's waiting for a player", () => {
  const tables = [table("a", [ask("a1", 1), ask("a3", 3)]), table("b", [ask("b2", 2), ask("b4", 4)])];

  it("is newest first, across campaigns", () => {
    expect(keys(waitingAcross(tables, ME, new Set()))).toEqual(["b4", "a3", "b2", "a1"]);
  });

  it("starts with what the link names", () => {
    expect(keys(waitingAcross(tables, ME, new Set(), { campaign: "a", question: "a1" }))).toEqual(["a1", "a3", "b4", "b2"]);
  });

  it("drops what they've sent, what's for someone else, and what can't be answered yet", () => {
    const { antiphonyPromptUri: _, ...unpublished } = ask("later", 5);
    const mixed = [table("a", [ask("sent", 1), ask("theirs", 2, { audience: ["at://char.you"] }), unpublished, ask("mine", 3)])];
    expect(keys(waitingAcross(mixed, ME, new Set([uri("sent")])))).toEqual(["mine"]);
  });

  it("drops an older question once its chapter is told", () => {
    const told = [{ status: "ready", createdAt: "2026-12-02T12:00:00Z" }] as unknown as Chapter[];
    expect(myQuestions(table("a", [ask("old", 1), ask("new", 3)], told), ME, "char.me", new Set()).ask.map((p) => p.title)).toEqual(["new"]);
  });
});

describe("a narrator's question", () => {
  it("offers its two options to tap only when it asks them to choose", () => {
    const turn = { question: "Which is it?", attribute: "class" as const, candidates: ["paladin", "ranger"] };
    expect(askedByNarrator({ ...turn, kind: "choose" }).options).toEqual([{ value: "paladin", label: "Paladin" }, { value: "ranger", label: "Ranger" }]);
    expect(askedByNarrator({ ...turn, kind: "ask" }).options).toBeUndefined();
  });
});
