import {
  AtgrpAbout,
  AtgrpCollections,
  AtgrpConfig,
  AtgrpGroupSummary,
  AtgrpMethods,
  AtgrpSpaces,
  spaceRefUri,
} from "@bardcast/domain";
import {
  GroupHostError,
  type ConfirmationResult,
  type GroupHostGateway,
  type JoinGroupResult,
} from "../../ports/group-host.js";
import type { OAuthSessionLike } from "./rpg-actor-writer.js";

export interface AtprotoGroupHostGatewayConfig {
  /** Restore a signed-in player's AT Protocol OAuth session for PDS/proxy calls. */
  restoreSession: (did: string) => Promise<OAuthSessionLike | null>;
  /** Base URL of the PLC directory for `did:plc:*` resolution. Defaults to `https://plc.directory`. */
  plcDirectoryUrl?: string;
  /** Custom fetch implementation (for testing or Workers). */
  fetchImpl?: typeof fetch;
}

interface DidDocService {
  id?: string;
  type?: string;
  serviceEndpoint?: string;
}

interface DidDocument {
  alsoKnownAs?: string[];
  service?: DidDocService[];
}

interface XrpcErrorBody {
  error?: string;
  message?: string;
}

/**
 * AT Protocol adapter for Atmosphere Groups (`org.atgrp.*`).
 *
 * - Public metadata (`resolveGroup`) reads `org.atgrp.about` and `org.atgrp.config`
 *   from the group host's `org.atgrp.meta/self` space via `com.atproto.space.getRecord`.
 * - Personal member methods (`requestJoin`, `cancelJoinRequest`, `leaveGroup`)
 *   are proxied through the member's own PDS using `atproto-proxy: <groupDid>#atproto_pds`
 *   so the PDS attaches service auth signed by the member's account.
 * - Membership confirmations (`org.atgrp.confirmation`) are written to and
 *   deleted from the member's own PDS in the group's `org.atgrp.members/self` space.
 */
export class AtprotoGroupHostGateway implements GroupHostGateway {
  private readonly plcUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: AtprotoGroupHostGatewayConfig) {
    this.plcUrl = (config.plcDirectoryUrl ?? "https://plc.directory").replace(/\/+$/, "");
    this.fetchImpl = config.fetchImpl ?? ((...args) => globalThis.fetch(...args));
  }

  async resolveGroup(groupDid: `did:${string}`): Promise<AtgrpGroupSummary | null> {
    const resolved = await this.resolveDidDoc(groupDid);
    if (!resolved?.pdsEndpoint) return null;

    const metaSpace = spaceRefUri({
      authority: groupDid,
      spaceType: AtgrpSpaces.meta,
      skey: "self",
    });

    const [aboutRaw, configRaw] = await Promise.all([
      this.getSpaceRecord(resolved.pdsEndpoint, metaSpace, groupDid, AtgrpCollections.about, "self"),
      this.getSpaceRecord(resolved.pdsEndpoint, metaSpace, groupDid, AtgrpCollections.config, "self"),
    ]);

    if (!aboutRaw) return null;
    const about = AtgrpAbout.safeParse(aboutRaw);
    if (!about.success) return null;

    const parsedConfig = configRaw ? AtgrpConfig.safeParse(configRaw) : null;
    const joinPolicy = parsedConfig?.success ? parsedConfig.data.joinPolicy : "invite";

    return AtgrpGroupSummary.parse({
      did: groupDid,
      ...(resolved.handle ? { handle: resolved.handle } : {}),
      displayName: about.data.displayName,
      ...(about.data.description ? { description: about.data.description } : {}),
      joinPolicy,
      hostEndpoint: resolved.pdsEndpoint,
    });
  }

  async requestJoin(input: {
    playerDid: `did:${string}`;
    groupDid: `did:${string}`;
  }): Promise<JoinGroupResult> {
    const res = await this.callGroupMethod(input.playerDid, input.groupDid, AtgrpMethods.requestJoin);
    const body = (await res.json().catch(() => ({}))) as { status?: string; membership?: unknown };
    const status = body.status === "joined" || body.membership ? "joined" : "pending";
    return { status };
  }

  async cancelJoinRequest(input: {
    playerDid: `did:${string}`;
    groupDid: `did:${string}`;
  }): Promise<void> {
    await this.callGroupMethod(input.playerDid, input.groupDid, AtgrpMethods.cancelJoinRequest);
  }

  async leaveGroup(input: {
    playerDid: `did:${string}`;
    groupDid: `did:${string}`;
  }): Promise<void> {
    await this.callGroupMethod(input.playerDid, input.groupDid, AtgrpMethods.leaveGroup);
  }

  async confirmMembership(input: {
    playerDid: `did:${string}`;
    groupDid: `did:${string}`;
    now: string;
  }): Promise<ConfirmationResult> {
    const session = await this.requireSession(input.playerDid);
    const membersSpace = spaceRefUri({
      authority: input.groupDid,
      spaceType: AtgrpSpaces.members,
      skey: "self",
    });

    const res = await session.fetchHandler("/xrpc/com.atproto.space.putRecord", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        space: membersSpace,
        repo: input.playerDid,
        collection: AtgrpCollections.confirmation,
        rkey: "self",
        record: {
          $type: AtgrpCollections.confirmation,
          createdAt: input.now,
        },
      }),
    });

    if (!res.ok) {
      throw await this.mapHttpError(res, "Writing group membership confirmation failed");
    }

    const written = (await res.json()) as { uri: string; cid: string };
    return { uri: written.uri, cid: written.cid };
  }

  async removeConfirmation(input: {
    playerDid: `did:${string}`;
    groupDid: `did:${string}`;
  }): Promise<void> {
    const session = await this.requireSession(input.playerDid);
    const membersSpace = spaceRefUri({
      authority: input.groupDid,
      spaceType: AtgrpSpaces.members,
      skey: "self",
    });

    const res = await session.fetchHandler("/xrpc/com.atproto.space.deleteRecord", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        space: membersSpace,
        repo: input.playerDid,
        collection: AtgrpCollections.confirmation,
        rkey: "self",
      }),
    });

    if (!res.ok && res.status !== 404) {
      throw await this.mapHttpError(res, "Deleting group membership confirmation failed");
    }
  }

  private async requireSession(playerDid: string): Promise<OAuthSessionLike> {
    const session = await this.config.restoreSession(playerDid);
    if (!session) {
      throw new GroupHostError(
        "unauthorized",
        "Sign in with your AT Protocol account to interact with Atmosphere Groups.",
      );
    }
    return session;
  }

  private async callGroupMethod(
    playerDid: `did:${string}`,
    groupDid: `did:${string}`,
    method: string,
  ): Promise<Response> {
    const session = await this.requireSession(playerDid);
    const res = await session.fetchHandler(`/xrpc/${method}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "atproto-proxy": `${groupDid}#atproto_pds`,
      },
      body: JSON.stringify({}),
    });

    if (!res.ok) {
      throw await this.mapHttpError(res, `${method} failed`);
    }
    return res;
  }

  private async mapHttpError(res: Response, fallbackPrefix: string): Promise<GroupHostError> {
    const errBody = (await res.json().catch(() => ({}))) as XrpcErrorBody;
    if (res.status === 401) {
      return new GroupHostError("unauthorized", "Your AT Protocol session expired; sign in again.");
    }
    if (errBody.error === "JoinClosed") {
      return new GroupHostError(
        "join_closed",
        errBody.message || "This group requires an invitation to join.",
      );
    }
    if (errBody.error === "InvalidScope" || errBody.error === "InsufficientScope") {
      return new GroupHostError(
        "scope_missing",
        "Sign out and back in to grant Atmosphere Groups permissions on your PDS.",
      );
    }
    if (res.status === 403) {
      return new GroupHostError(
        "forbidden",
        errBody.message || errBody.error || "Not authorized for this Atmosphere Group.",
      );
    }
    if (res.status === 404) {
      return new GroupHostError(
        "not_found",
        errBody.message || errBody.error || "Atmosphere Group not found.",
      );
    }
    return new GroupHostError(
      "upstream",
      errBody.message || errBody.error || `${fallbackPrefix} (${res.status})`,
    );
  }

  private async resolveDidDoc(
    did: `did:${string}`,
  ): Promise<{ pdsEndpoint: string; handle?: string } | null> {
    let url: string | null = null;
    if (did.startsWith("did:plc:")) {
      url = `${this.plcUrl}/${encodeURIComponent(did)}`;
    } else if (did.startsWith("did:web:")) {
      const host = decodeURIComponent(did.slice("did:web:".length)).replace(/:/g, "/");
      if (host) url = `https://${host}/.well-known/did.json`;
    }
    if (!url) return null;

    try {
      const res = await this.fetchImpl(url, { headers: { Accept: "application/json" } });
      if (!res.ok) return null;
      const doc = (await res.json()) as DidDocument;
      const pds = doc.service?.find(
        (s) => s.id === "#atproto_pds" || s.type === "AtprotoPersonalDataServer",
      );
      if (!pds?.serviceEndpoint) return null;
      const akaMatch = doc.alsoKnownAs
        ?.map((a) => /^at:\/\/([^/]+)$/.exec(a))
        .find((m): m is RegExpExecArray => m !== null);
      const handle = akaMatch?.[1];
      return {
        pdsEndpoint: pds.serviceEndpoint.replace(/\/+$/, ""),
        ...(handle ? { handle } : {}),
      };
    } catch {
      return null;
    }
  }

  private async getSpaceRecord(
    hostEndpoint: string,
    space: string,
    repo: string,
    collection: string,
    rkey: string,
  ): Promise<unknown | null> {
    const qs = new URLSearchParams({ space, repo, collection, rkey });
    try {
      const res = await this.fetchImpl(
        `${hostEndpoint}/xrpc/com.atproto.space.getRecord?${qs}`,
        { headers: { Accept: "application/json" } },
      );
      if (!res.ok) return null;
      const body = (await res.json()) as { value?: unknown };
      return body.value ?? null;
    } catch {
      return null;
    }
  }
}
