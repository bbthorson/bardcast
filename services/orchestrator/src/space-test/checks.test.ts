import { ScopePermissions } from "@atproto/oauth-scopes";
import { describe, expect, it } from "vitest";
import { OWNER_SCOPE, refused, STRANGER_SCOPE } from "./checks.js";

describe("the space test", () => {
  it("only counts a refusal as private, not a failure to answer", () => {
    expect(refused({ status: 401, error: "AuthMissing", body: {} })).toBe(true);
    expect(refused({ status: 400, error: "SpaceNotFound", body: {} })).toBe(true);
    expect(refused({ status: 200, body: {} })).toBe(false);
    expect(refused({ status: 404, body: {} })).toBe(false);
    expect(refused({ status: 429, error: "RateLimitExceeded", body: {} })).toBe(false);
    expect(refused({ status: 501, error: "MethodNotImplemented", body: {} })).toBe(false);
  });

  it("names its collection, so an unpublished space type can be granted, and asks for nothing public", () => {
    for (const scope of [...OWNER_SCOPE.split(" "), STRANGER_SCOPE]) {
      expect(new ScopePermissions(scope).scopes.size, scope).toBe(1);
      expect(scope.startsWith("repo:")).toBe(false);
    }
    expect(OWNER_SCOPE).toContain("collection=dev.antiphony.audio.post");
  });
});
