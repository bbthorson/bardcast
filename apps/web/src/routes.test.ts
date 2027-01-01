import { describe, expect, it } from "vitest";
import { path, placeOf } from "./routes.js";

const where = (to: string) => placeOf(to.split("?")[0]!);

describe("addresses", () => {
  it("lead back to what they were made for", () => {
    expect(where(path.home)).toEqual({ at: "home" });
    expect(where(path.characters)).toEqual({ at: "characters" });
    expect(where(path.campaigns)).toEqual({ at: "campaigns" });
    expect(where(path.dm("c 1"))).toEqual({ at: "dm" });
    expect(where(path.create)).toEqual({ at: "create" });
    expect(where(path.joinWith("A1"))).toEqual({ at: "join" });
    expect(where(path.mist({ invite: "A1" }))).toEqual({ at: "mist" });
    expect(where(path.data)).toEqual({ at: "data" });
    expect(where(path.campaign("c/1", 3))).toEqual({ at: "campaign", campaignId: "c/1" });
    expect(where(path.createIn("chat.1"))).toEqual({ at: "create" });
    expect(where(path.group("chat/1"))).toEqual({ at: "group", chatId: "chat/1" });
    expect(where(path.character("c1", "did:plc:x"))).toEqual({ at: "character", campaignId: "c1", characterId: "did:plc:x" });
    expect(where(path.creation("cr1", "A1"))).toEqual({ at: "creation", creationId: "cr1" });
  });

  it("don't break on a badly encoded or unknown one", () => {
    expect(placeOf("/campaigns/%E0%A4%A")).toEqual({ at: "campaign", campaignId: "%E0%A4%A" });
    expect(placeOf("/nowhere")).toEqual({ at: "home" });
  });
});
