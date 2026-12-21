import { describe, expect, it, vi } from "vitest";
import { AtgrpCollections, AtgrpMethods, AtgrpSpaces, spaceRefUri } from "@bardcast/domain";
import { AtprotoGroupHostGateway } from "./group-host.js";
import { GroupHostError } from "../../ports/group-host.js";
import type { OAuthSessionLike } from "./rpg-actor-writer.js";

const GROUP = "did:plc:tablegroup" as const;
const ALICE = "did:plc:alice" as const;
const HOST = "https://groups.example";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("AtprotoGroupHostGateway", () => {
  it("resolves a group's public meta records (about + config) from its group host", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === `https://plc.directory/${encodeURIComponent(GROUP)}`) {
        return jsonResponse({
          id: GROUP,
          alsoKnownAs: ["at://friday-table.groups.example"],
          service: [{ id: "#atproto_pds", type: "AtprotoPersonalDataServer", serviceEndpoint: HOST }],
        });
      }
      if (url.startsWith(`${HOST}/xrpc/com.atproto.space.getRecord?`)) {
        const params = new URL(url).searchParams;
        expect(params.get("space")).toBe(
          spaceRefUri({ authority: GROUP, spaceType: AtgrpSpaces.meta, skey: "self" }),
        );
        if (params.get("collection") === AtgrpCollections.about) {
          return jsonResponse({
            value: {
              $type: AtgrpCollections.about,
              displayName: "Friday Night Table",
              description: "Weekly 5e actual play",
            },
          });
        }
        if (params.get("collection") === AtgrpCollections.config) {
          return jsonResponse({
            value: {
              $type: AtgrpCollections.config,
              joinPolicy: "approval",
            },
          });
        }
      }
      return new Response("not found", { status: 404 });
    });

    const gateway = new AtprotoGroupHostGateway({
      restoreSession: async () => null,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const summary = await gateway.resolveGroup(GROUP);
    expect(summary).toEqual({
      did: GROUP,
      handle: "friday-table.groups.example",
      displayName: "Friday Night Table",
      description: "Weekly 5e actual play",
      joinPolicy: "approval",
      hostEndpoint: HOST,
    });
  });

  it("proxies requestJoin, cancelJoinRequest, and leaveGroup via atproto-proxy", async () => {
    const fetchHandler = vi.fn(async (pathname: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("atproto-proxy")).toBe(`${GROUP}#atproto_pds`);
      if (pathname === `/xrpc/${AtgrpMethods.requestJoin}`) {
        return jsonResponse({ status: "joined" });
      }
      return jsonResponse({});
    });
    const session: OAuthSessionLike = { fetchHandler };

    const gateway = new AtprotoGroupHostGateway({
      restoreSession: async (did) => (did === ALICE ? session : null),
    });

    expect(await gateway.requestJoin({ playerDid: ALICE, groupDid: GROUP })).toEqual({ status: "joined" });
    await gateway.cancelJoinRequest({ playerDid: ALICE, groupDid: GROUP });
    await gateway.leaveGroup({ playerDid: ALICE, groupDid: GROUP });

    expect(fetchHandler).toHaveBeenCalledTimes(3);
  });

  it("maps JoinClosed and InsufficientScope errors cleanly", async () => {
    const session: OAuthSessionLike = {
      fetchHandler: vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ error: "JoinClosed", message: "Invite only" }, 400))
        .mockResolvedValueOnce(jsonResponse({ error: "InsufficientScope" }, 403)),
    };
    const gateway = new AtprotoGroupHostGateway({
      restoreSession: async () => session,
    });

    await expect(gateway.requestJoin({ playerDid: ALICE, groupDid: GROUP })).rejects.toMatchObject({
      name: "GroupHostError",
      code: "join_closed",
    } satisfies Partial<GroupHostError>);

    await expect(gateway.leaveGroup({ playerDid: ALICE, groupDid: GROUP })).rejects.toMatchObject({
      name: "GroupHostError",
      code: "scope_missing",
    } satisfies Partial<GroupHostError>);
  });

  it("writes and deletes org.atgrp.confirmation in the group's members space", async () => {
    const membersSpace = spaceRefUri({ authority: GROUP, spaceType: AtgrpSpaces.members, skey: "self" });
    const fetchHandler = vi.fn(async (pathname: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body.space).toBe(membersSpace);
      expect(body.repo).toBe(ALICE);
      expect(body.collection).toBe(AtgrpCollections.confirmation);
      expect(body.rkey).toBe("self");
      if (pathname === "/xrpc/com.atproto.space.putRecord") {
        return jsonResponse({
          uri: `${membersSpace}/${ALICE}/${AtgrpCollections.confirmation}/self`,
          cid: "bafyconfirm123",
        });
      }
      return jsonResponse({});
    });

    const gateway = new AtprotoGroupHostGateway({
      restoreSession: async () => ({ fetchHandler }),
    });

    const res = await gateway.confirmMembership({
      playerDid: ALICE,
      groupDid: GROUP,
      now: "2026-12-15T00:00:00Z",
    });
    expect(res.cid).toBe("bafyconfirm123");

    await gateway.removeConfirmation({ playerDid: ALICE, groupDid: GROUP });
    expect(fetchHandler).toHaveBeenCalledTimes(2);
  });
});
