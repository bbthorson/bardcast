import { firstLineFor, type PromptWithAnswers } from "@bardcast/domain";
import { expect, it } from "vitest";
import { isNewHere } from "./tables.js";

it("knows somebody who's walked in and not said a word", () => {
  const answered = (by: string[]) => [{ antiphonyPromptUri: "at:q", audience: [], answers: { answered: by, waiting: [] } }] as unknown as PromptWithAnswers[];
  expect(isNewHere(false, answered(["char.bram"]), "char.noor")).toBe(true);
  expect(isNewHere(false, answered(["char.noor"]), "char.noor")).toBe(false);
  // Said something in the chat, an older server that doesn't say, and nobody to say it as.
  expect([isNewHere(true, [], "char.noor"), isNewHere(undefined, [], "char.noor"), isNewHere(false, [], null)]).toEqual([false, false, false]);
});

it("only has them all turn round if there's anybody there", () => {
  expect([firstLineFor([]), firstLineFor(["Bram"]), firstLineFor(["Bram", "Wren"])]).toEqual([
    null,
    "Bram has turned to look at you. Say something.",
    "They've all turned to look at you. Say something.",
  ]);
});
