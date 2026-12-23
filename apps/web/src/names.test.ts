import type { CharacterProfile } from "@bardcast/domain";
import { expect, it } from "vitest";
import { memberName, memberShortName } from "./names.js";

const profile = { displayName: "Wren Ashdown" } as CharacterProfile;

it("calls people by their character, then their handle, and never by an account ID", () => {
  const names = (m: Parameters<typeof memberName>[0]) => [memberName(m), memberShortName(m)];
  expect(names({ profile, handle: "wren.example" })).toEqual(["Wren Ashdown", "Wren"]);
  expect(names({ profile: null, handle: "wren.example" })).toEqual(["@wren.example", "@wren.example"]);
  expect(names({ profile: null })).toEqual(["a new player", "a new player"]);
  expect(names(undefined)).toEqual(["a new player", "a new player"]);
});
