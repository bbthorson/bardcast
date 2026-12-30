import type { AtgrpGroupSummary } from "@bardcast/domain";

export type GroupHostErrorCode =
  | "unauthorized"
  | "scope_missing"
  | "not_found"
  | "join_closed"
  | "forbidden"
  | "upstream";

export class GroupHostError extends Error {
  constructor(
    public readonly code: GroupHostErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "GroupHostError";
  }
}

export interface JoinGroupResult {
  /** `"joined"` when an open group or valid invite admitted immediately; `"pending"` for approval groups. */
  status: "joined" | "pending";
}

export interface ConfirmationResult {
  uri: string;
  cid: string;
}

/**
 * Port for interacting with Atmosphere Groups (`org.atgrp.*`) hosts.
 *
 * Covers public group metadata resolution and personal member operations
 * (requesting/cancelling join, leaving, and writing/deleting the member's
 * `org.atgrp.confirmation` record in `org.atgrp.members/self`).
 *
 * TODO(bardcast): add group-account OAuth operations (`prompt=create`,
 * `com.atproto.space.createSpace` with `org.atgrp.policy`, shared app sessions,
 * and `org.atgrp.invite` delivery) once group-account OAuth is wired into
 * `@phonicfactory/atproto-cf-auth`.
 */
export interface GroupHostGateway {
  /**
   * Resolve a group's public `org.atgrp.about` and `org.atgrp.config` records
   * from its `org.atgrp.meta/self` space. Returns `null` if the DID cannot be
   * resolved or is not a readable Atmosphere Group.
   */
  resolveGroup(groupDid: `did:${string}`): Promise<AtgrpGroupSummary | null>;

  /** Call `org.atgrp.requestJoin` as the signed-in player. */
  requestJoin(input: {
    playerDid: `did:${string}`;
    groupDid: `did:${string}`;
  }): Promise<JoinGroupResult>;

  /** Call `org.atgrp.cancelJoinRequest` as the signed-in player. */
  cancelJoinRequest(input: {
    playerDid: `did:${string}`;
    groupDid: `did:${string}`;
  }): Promise<void>;

  /** Call `org.atgrp.leaveGroup` as the signed-in player. */
  leaveGroup(input: {
    playerDid: `did:${string}`;
    groupDid: `did:${string}`;
  }): Promise<void>;

  /**
   * Write the player's `org.atgrp.confirmation` (`rkey: "self"`) into the
   * group's `org.atgrp.members/self` space on the player's own PDS.
   */
  confirmMembership(input: {
    playerDid: `did:${string}`;
    groupDid: `did:${string}`;
    now: string;
  }): Promise<ConfirmationResult>;

  /**
   * Remove the player's `org.atgrp.confirmation` (`rkey: "self"`) from the
   * group's `org.atgrp.members/self` space on the player's own PDS.
   */
  removeConfirmation(input: {
    playerDid: `did:${string}`;
    groupDid: `did:${string}`;
  }): Promise<void>;
}
