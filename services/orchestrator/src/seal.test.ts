import { beforeEach, describe, expect, it } from "vitest";
import { InMemoryStore } from "./adapters/in-memory-store.js";
import { StubIdentityProvider } from "./adapters/stub-identity-provider.js";
import { createApp } from "./app.js";
import type { CoreServices } from "./ports/index.js";

const WREN = "did:plc:wren";
const DM = "did:plc:dana";
const press = (v: number) => Array.from({ length: 72 }, () => v);

describe("a player's seal", () => {
  let app: ReturnType<typeof createApp>;
  const as = (did: string, path: string, imprint?: unknown) =>
    app.request(path, { headers: { "X-Acting-Did": did, "content-type": "application/json" }, ...(imprint ? { method: "POST", body: JSON.stringify({ imprint }) } : {}) });

  beforeEach(async () => {
    const store = new InMemoryStore();
    app = createApp({ store, identity: new StubIdentityProvider() } as unknown as CoreServices);
    await store.putCampaign("campaign.x", { title: "Vigil", dm: DM, party: [`at://${WREN}`], createdAt: "2026-01-01T00:00:00Z" });
    await store.putCharacter(WREN, { displayName: "Wren", player: WREN, drives: [], createdAt: "2026-01-01T00:00:00Z" } as never);
  });

  it("is theirs to press again, and the whole table sees it", async () => {
    expect(await (await as(WREN, "/api/seal")).json()).toEqual({ imprint: null });
    expect((await as(WREN, "/api/seal", press(0.2))).status).toBe(204);
    expect((await as(WREN, "/api/seal", press(0.6))).status).toBe(204);
    await as(DM, "/api/seal", press(0.9));
    expect(await (await as(WREN, "/api/seal")).json()).toEqual({ imprint: press(0.6) });
    expect(await (await as(DM, "/api/campaigns/campaign.x")).json()).toMatchObject({ party: [{ player: WREN, imprint: press(0.6) }], dmImprint: press(0.9) });
    // Nobody here signed in with a handle, so none is made up.
    expect(await (await as(WREN, "/api/campaigns/campaign.x")).json()).not.toHaveProperty("dmHandle");
  });

  it("only takes the shape of a voice", async () => {
    expect((await as(WREN, "/api/seal", [0.5])).status).toBe(400);
    expect((await as(WREN, "/api/seal", press(4))).status).toBe(400);
    expect((await app.request("/api/seal")).status).toBe(401);
  });
});
