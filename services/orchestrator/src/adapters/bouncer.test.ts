import { describe, expect, it } from "vitest";
import { bouncerRef, BouncerSpacePolicies } from "./bouncer.js";

const SPACE = "at:space/did:plc:dm/app.bardcast.space.campaign/campaign.1a2b";

function bouncer(answer: () => Response) {
  const asked: { url: string; auth: string | null; body: unknown }[] = [];
  const policies = new BouncerSpacePolicies({
    bouncerDid: "did:web:bouncer.example",
    sign: async (lxm) => `signed for ${lxm}`,
    fetch: async (input, init) => {
      asked.push({ url: String(input), auth: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) });
      return answer();
    },
  });
  return { policies, asked };
}

describe("policies at Bouncer", () => {
  it("says who reads and who writes apart, signed for that one method", async () => {
    const stored = { kind: "allowlist", spaceRef: SPACE, dids: ["did:web:bardcast.app"], writerDids: ["did:plc:wren"], allowWrite: false };
    const { policies, asked } = bouncer(() => Response.json({ policy: { ...stored, ownerDid: "did:plc:dm", updatedAt: 1 } }));
    await policies.put(SPACE, { readers: ["did:web:bardcast.app"], writers: ["did:plc:wren"] });
    expect(asked).toEqual([
      {
        url: "https://bouncer.example/xrpc/com.phonicfactory.bouncer.putSpacePolicy",
        auth: "Bearer signed for com.phonicfactory.bouncer.putSpacePolicy",
        body: stored,
      },
    ]);
    expect(bouncerRef("did:web:bouncer.example")).toBe("did:web:bouncer.example#bouncer");
  });

  it("forgets a space", async () => {
    const { policies, asked } = bouncer(() => Response.json({ deleted: false }));
    await policies.delete(SPACE);
    expect(asked).toEqual([{ url: "https://bouncer.example/xrpc/com.phonicfactory.bouncer.deleteSpacePolicy", auth: "Bearer signed for com.phonicfactory.bouncer.deleteSpacePolicy", body: { spaceRef: SPACE } }]);
  });

  it("fails when Bouncer refuses, so it's tried again", async () => {
    const { policies } = bouncer(() => Response.json({ error: "NotSpaceAuthority", message: "not your kind of space" }, { status: 403 }));
    await expect(policies.put(SPACE, { readers: ["did:web:bardcast.app"], writers: [] })).rejects.toThrow("not your kind of space");
  });
});
