import type { CreationView, OwnCharacter } from "@bardcast/domain";
import { expect, it } from "vitest";
import { whoIsIn } from "./Home.js";

const made = (id: string, status: string, answered = true) =>
  ({ id, creation: { status, name: { confirmed: id }, turns: answered ? [{ reply: {} }] : [], ...(status === "confirmed" ? { character: `char.${id}` } : {}) } }) as unknown as CreationView;
const imported = [{ id: "char.old", profile: { displayName: "Old" } }] as unknown as OwnCharacter[];
const ids = (people: Array<{ id: string; isMe: boolean }>) => people.map((p) => (p.isMe ? `me:${p.id}` : p.id));

it("stands you with your party, and your other characters at the bar", () => {
  const room = whoIsIn({ names: { "char.wren": "Wren", "char.bram": "Bram" }, myCharacterId: "char.wren" }, { made: [made("wren", "confirmed")], imported });
  expect(ids(room.party)).toEqual(["me:char.wren", "char.bram"]);
  expect(ids(room.atBar)).toEqual(["char.old"]);
});

it("stands you there as your newest character when you're in no campaign", () => {
  const room = whoIsIn(undefined, { made: [made("ilsa", "confirmed")], imported });
  expect(ids(room.party)).toEqual(["me:char.ilsa"]);
  expect(ids(room.atBar)).toEqual(["char.old"]);
});

it("keeps a corner for a character you've started on, and none for one you haven't", () => {
  expect(whoIsIn(undefined, { made: [made("blank", "talking", false), made("half", "talking")], imported: [] })).toEqual({ party: [], atBar: [], unfinished: "half" });
});
