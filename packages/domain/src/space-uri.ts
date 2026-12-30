import { AtUri } from "@atproto/syntax";
import { parseSpaceRecordUri, parseSpaceUri, spaceUri } from "@phonicfactory/atproto-cf-auth/spaces";

export { parseSpaceRecordUri, parseSpaceUri, spaceRecordUri, spaceUri, type SpaceParts } from "@phonicfactory/atproto-cf-auth/spaces";

/**
 * The one place Bardcast reads or builds an atproto record URI.
 *
 * Bardcast doesn't spell URIs itself. Space URIs come from
 * `@phonicfactory/atproto-cf-auth/spaces`, shared with our other apps, and the rest
 * from `@atproto/syntax`. Both take the Spaces public beta `at:space/{authority}/{spaceType}/{skey}/{author}/{collection}/{rkey}`
 * format (adopted in Antiphony contract 0.11.0 / `@phonicfactory/antiphony-shared` 0.16.0
 * and graduated to `@atproto/syntax` 0.8.0).
 *
 * Bardcast does not mint space URIs itself: Antiphony mints them for the posts
 * it holds, and Bardcast only reads the space and author off them.
 */

function parse(s: string): AtUri | null {
  try {
    return new AtUri(s);
  } catch {
    return null;
  }
}

/**
 * Whether `s` is a record URI Bardcast accepts:
 *
 *  - a space URI, only as the shared package parses and prints it (so a format
 *    change follows the pin);
 *  - a flat URI that `@atproto/syntax` accepts;
 *  - or a flat local placeholder, `at://{local id}/…`, which stores already hold:
 *    `at://campaign.1a2b3c4d/…` names a campaign by its local id, and a local id
 *    whose last label starts with a digit isn't a valid handle. They never name
 *    a space record. TODO(bardcast): retire them when seats, actions and
 *    chapters are written to the campaign's space (docs/spaces-beta-readiness.md).
 */
export function isRecordUri(s: string): boolean {
  const u = parse(s);
  if (u?.isSpace) return parseSpaceRecordUri(s) !== null || parseSpaceUri(s) !== null;
  if (u?.toString() === s && !u.pathname.startsWith("/space/")) return true;
  return isLocalPlaceholder(s);
}

const LOCAL_PLACEHOLDER = "at://";

function isLocalPlaceholder(s: string): boolean {
  if (!s.startsWith(LOCAL_PLACEHOLDER)) return false;
  const host = s.slice(LOCAL_PLACEHOLDER.length).split("/", 1)[0] ?? "";
  // A host that claims to be a DID must be one the parser accepts, and nothing
  // shaped like a space may get through as a placeholder.
  return host.length > 0 && !host.startsWith("did:") && !s.includes("/space/");
}

/** A record's rkey, for a flat or a space URI alike, or "" if it names none. */
export function rkeyOfRecordUri(uri: string): string {
  return parse(uri)?.rkey ?? "";
}

/** A record in an account's own public repo, or null for one in a space, a placeholder, or no record. */
export function parseRepoRecordUri(uri: string): { repo: string; collection: string; rkey: string } | null {
  const u = parse(uri);
  if (!u || u.isSpace || !u.host.startsWith("did:") || !u.collection || !u.rkey) return null;
  return { repo: u.host, collection: u.collection, rkey: u.rkey };
}

/** Whether a recording is in a space of this person's own, rather than one Bardcast runs. */
export function inSpaceOf(uri: string, did: string): boolean {
  return parseSpaceRecordUri(uri)?.authority === did;
}

/** The URI of the space a record is in, or null if it isn't in one. */
export function spaceOfRecordUri(uri: string): string | null {
  const at = parseSpaceRecordUri(uri);
  return at && spaceUri({ authority: at.authority, type: at.type, key: at.key });
}
