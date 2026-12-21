import { z } from "zod";
import { Did, IsoDateTime } from "./ids.js";
import type { SpaceKey } from "./spaces.js";

/**
 * Atmosphere Groups (`org.atgrp.*`) protocol constants, schemas, and helpers.
 *
 * Spec: https://tangled.org/atmospheregroups.org/spec (beta, 2026-12-01).
 *
 * A Bardcast table (friends who play together) is an Atmosphere Group with its
 * own DID hosted on an Atmosphere Groups host. Each campaign can live as a
 * modality space (`SpaceTypes.campaign`, keyed by campaign id) under the
 * table's group DID, governed by an `org.atgrp.policy` space policy.
 */

export const ATGRP_NSID_ROOT = "org.atgrp" as const;

/** Standard Atmosphere Groups space types (`skey` is always `"self"`). */
export const AtgrpSpaces = {
  /** Group metadata (`about`, `config`). Often public, may be private to members. */
  meta: "org.atgrp.meta",
  /** Membership, roles, rules, labeler, and space index. Gated to members. */
  members: "org.atgrp.members",
  /** Hosted by each user (not by groups). Where `org.atgrp.invite` records arrive. */
  inbox: "org.atgrp.inbox",
} as const;

/** Record collections defined by the Atmosphere Groups spec. */
export const AtgrpCollections = {
  declaration: "org.atgrp.declaration",
  about: "org.atgrp.about",
  config: "org.atgrp.config",
  rule: "org.atgrp.rule",
  labeler: "org.atgrp.labeler",
  space: "org.atgrp.space",
  role: "org.atgrp.role",
  membership: "org.atgrp.membership",
  confirmation: "org.atgrp.confirmation",
  invite: "org.atgrp.invite",
} as const;

/** XRPC methods defined by the Atmosphere Groups spec. */
export const AtgrpMethods = {
  // Member personal actions (service auth from the member's own PDS)
  requestJoin: "org.atgrp.requestJoin",
  cancelJoinRequest: "org.atgrp.cancelJoinRequest",
  leaveGroup: "org.atgrp.leaveGroup",
  // Group admin/member-management actions (group account OAuth session)
  listJoinRequests: "org.atgrp.listJoinRequests",
  denyJoinRequest: "org.atgrp.denyJoinRequest",
} as const;

/** The Atmosphere Groups space policy `$type`. */
export const ATGRP_POLICY_TYPE = "org.atgrp.policy" as const;

/** Standard Atmosphere Groups permission sets for group-account OAuth sessions. */
export const AtgrpPermissionSets = {
  manageBasic: "org.atgrp.authManageBasic",
  manageMembers: "org.atgrp.authManageMembers",
  moderate: "org.atgrp.authModerate",
  manageAdmin: "org.atgrp.authManageAdmin",
  participate: "org.atgrp.authParticipate",
} as const;

/** Default role IDs created by group hosts, plus Bardcast's DM convention. */
export const AtgrpRoles = {
  admin: "admin",
  member: "member",
  /** Optional custom role for Dungeon Masters in a multi-campaign table (min 3 chars per spec). */
  dungeonMaster: "dungeon-master",
} as const;

/**
 * Atmosphere Groups role ID: label-value syntax (lowercase ASCII letters and
 * hyphens, at least 3 characters, starting and ending with a letter).
 */
export const AtgrpRoleId = z
  .string()
  .min(3)
  .max(64)
  .regex(/^[a-z][a-z-]*[a-z]$/, "Role ID must be lowercase letters and hyphens (min 3 chars)");
export type AtgrpRoleId = z.infer<typeof AtgrpRoleId>;

/** Join policy from `org.atgrp.config`. */
export const AtgrpJoinPolicy = z.enum(["open", "approval", "invite"]);
export type AtgrpJoinPolicy = z.infer<typeof AtgrpJoinPolicy>;

/** `org.atgrp.about` record in `org.atgrp.meta/self`. */
export const AtgrpAbout = z.object({
  $type: z.literal(AtgrpCollections.about).optional(),
  displayName: z.string().min(1).max(200),
  description: z.string().max(3000).optional(),
});
export type AtgrpAbout = z.infer<typeof AtgrpAbout>;

/** `org.atgrp.config` record in `org.atgrp.meta/self`. */
export const AtgrpConfig = z.object({
  $type: z.literal(AtgrpCollections.config).optional(),
  joinPolicy: AtgrpJoinPolicy.default("invite"),
});
export type AtgrpConfig = z.infer<typeof AtgrpConfig>;

/** `org.atgrp.membership` record (authored by group in `org.atgrp.members/self`, rkey = member DID). */
export const AtgrpMembership = z.object({
  $type: z.literal(AtgrpCollections.membership).optional(),
  roles: z.array(AtgrpRoleId).min(1),
  createdAt: IsoDateTime,
});
export type AtgrpMembership = z.infer<typeof AtgrpMembership>;

/** `org.atgrp.confirmation` record (authored by member in `org.atgrp.members/self`, rkey = `"self"`). */
export const AtgrpConfirmation = z.object({
  $type: z.literal(AtgrpCollections.confirmation).optional(),
  createdAt: IsoDateTime,
});
export type AtgrpConfirmation = z.infer<typeof AtgrpConfirmation>;

/** Per-role access grant inside `org.atgrp.policy`. */
export const AtgrpSpaceRoleGrant = z.object({
  read: z.boolean().default(false),
  write: z.boolean().default(false),
  /** Optional group-account OAuth permission strings granted to this role in this space. */
  permissions: z.array(z.string().min(1)).optional(),
});
export type AtgrpSpaceRoleGrant = z.infer<typeof AtgrpSpaceRoleGrant>;

/** `org.atgrp.policy` space policy for modality spaces under a group DID. */
export const AtgrpSpacePolicy = z.object({
  $type: z.literal(ATGRP_POLICY_TYPE),
  roles: z.record(AtgrpRoleId, AtgrpSpaceRoleGrant),
  /** When true, anyone may read the space (non-members still cannot write). */
  public: z.boolean().optional(),
  /** When true, omitted from the host-maintained `org.atgrp.space` index. */
  unlisted: z.boolean().optional(),
});
export type AtgrpSpacePolicy = z.infer<typeof AtgrpSpacePolicy>;

/** Summary of a resolved Atmosphere Group for display and campaign linking. */
export const AtgrpGroupSummary = z.object({
  did: Did,
  handle: z.string().min(1).optional(),
  displayName: z.string().min(1).max(200),
  description: z.string().max(3000).optional(),
  joinPolicy: AtgrpJoinPolicy,
  /** The group host's XRPC endpoint (resolved from the group's DID document `#atproto_pds`). */
  hostEndpoint: z.string().url().optional(),
});
export type AtgrpGroupSummary = z.infer<typeof AtgrpGroupSummary>;

/** Space key for a group's `org.atgrp.meta/self` space. */
export function groupMetaSpace(): SpaceKey {
  return { type: AtgrpSpaces.meta, skey: "self" };
}

/** Space key for a group's `org.atgrp.members/self` space. */
export function groupMembersSpace(): SpaceKey {
  return { type: AtgrpSpaces.members, skey: "self" };
}

/** Space key for a user's `org.atgrp.inbox/self` invite inbox space. */
export function userInboxSpace(): SpaceKey {
  return { type: AtgrpSpaces.inbox, skey: "self" };
}

/**
 * Default `org.atgrp.policy` for a Bardcast campaign modality space: private to
 * the table, listed in the group's space index, with both `admin` and `member`
 * roles granted read and write access (DM prompts + player replies).
 *
 * Extra role IDs (e.g. a campaign-specific role for a subset of a large table)
 * can be passed via `memberRoles`.
 */
export function campaignGroupPolicy(opts: {
  memberRoles?: string[];
  public?: boolean;
  unlisted?: boolean;
} = {}): AtgrpSpacePolicy {
  const roleIds = opts.memberRoles ?? [AtgrpRoles.admin, AtgrpRoles.member];
  const roles: Record<string, AtgrpSpaceRoleGrant> = {};
  for (const roleId of roleIds) {
    roles[roleId] = { read: true, write: true };
  }
  return {
    $type: ATGRP_POLICY_TYPE,
    roles,
    ...(opts.public !== undefined ? { public: opts.public } : {}),
    ...(opts.unlisted !== undefined ? { unlisted: opts.unlisted } : {}),
  };
}
