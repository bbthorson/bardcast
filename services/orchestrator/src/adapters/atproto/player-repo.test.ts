import { describe, expect, it } from "vitest";
import { AtprotoPlayerRepo } from "./player-repo.js";

const input = { did: "did:plc:alice", collection: "app.bardcast.character.profile", rkey: "3k", record: { displayName: "Gawain" } };
const answering = (status: number, body: unknown) =>
  new AtprotoPlayerRepo({ restoreSession: async () => ({ fetchHandler: async () => new Response(JSON.stringify(body), { status }) }) });

describe("AtprotoPlayerRepo", () => {
  it("puts the record in the player's repo", async () => {
    const sent: unknown[] = [];
    const repo = new AtprotoPlayerRepo({
      restoreSession: async (did) => ({
        fetchHandler: async (path, init) => {
          sent.push([did, path, JSON.parse(init!.body as string)]);
          return Response.json({ uri: "at://x", cid: "c", validationStatus: "unknown" });
        },
      }),
    });
    expect(await repo.putRecord(input)).toEqual({ uri: "at://x", cid: "c" });
    const { did, ...rest } = input;
    expect(sent).toEqual([[did, "/xrpc/com.atproto.repo.putRecord", { repo: did, ...rest }]]);
  });

  it("tells signing in again apart from trying again, and never repeats what the PDS said", async () => {
    await expect(new AtprotoPlayerRepo({ restoreSession: async () => null }).putRecord(input)).rejects.toMatchObject({ code: "unauthorized" });
    await expect(answering(401, {}).putRecord(input)).rejects.toMatchObject({ code: "unauthorized" });
    await expect(answering(403, { error: "ScopeMissing" }).putRecord(input)).rejects.toMatchObject({ code: "scope_missing" });
    await expect(answering(400, { error: "InvalidRequest", message: "displayName Gawain" }).putRecord(input)).rejects.toMatchObject({
      code: "upstream",
      message: "the PDS answered 400 InvalidRequest",
    });
    const unreachable = new AtprotoPlayerRepo({ restoreSession: async () => ({ fetchHandler: () => Promise.reject(new TypeError("Gawain")) }) });
    await expect(unreachable.putRecord(input)).rejects.toMatchObject({ code: "upstream", message: "couldn't reach the PDS (TypeError)" });
  });
});
