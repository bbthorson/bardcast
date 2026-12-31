import type { CreationView, OwnCharacter, Player } from "@bardcast/domain";
import { expect, it } from "vitest";
import type { Table } from "../tables.js";
import { upNextActions, whoIsIn } from "./Home.js";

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

it("leaves friends who are only talking alone, until there's a story", () => {
  const me = { did: "did:plc:me" } as Player;
  const table = (more: Partial<Table>) => ({ id: "campaign.x", campaign: { title: "X", party: ["at://did:plc:me"] }, isDm: true, prompts: [], chapters: [], heardThrough: 0, names: {}, myCharacterId: null, partial: false, ...more }) as unknown as Table;
  const keys = (t: Table) => upNextActions(me, [t], new Set(), new Map(), null).map((a) => a.key);
  expect(keys(table({}))).toEqual([]);
  expect(keys(table({ prompts: [{}] as unknown as Table["prompts"] }))).toEqual(["voice"]);
});
