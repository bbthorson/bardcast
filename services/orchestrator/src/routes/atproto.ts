import { Did, managingAppRef, parseSpaceRef } from "@bardcast/domain";
import { Hono, type Context } from "hono";
import { AtprotoIdentityProvider } from "../adapters/atproto/identity-provider.js";
import { type CoreServices, ServiceAuthError } from "../ports/index.js";
import { checkSpaceAccess } from "../use-cases/index.js";

/** The method a space host calls on its managing app (Spaces, November 12 protocol). */
const CHECK_ACCESS = "com.atproto.managedspace.checkAccess";

/** An XRPC error body: `{ error, message }`, which atproto clients read. */
function xrpcError(c: Context, status: 400 | 401 | 403 | 500 | 501, error: string, message: string) {
  return c.json({ error, message }, status);
}

/** We couldn't answer (the store, or the issuer's DID document): a failure, never a denial. */
function couldNotDecide(c: Context, err: unknown) {
  console.error(`${CHECK_ACCESS} could not decide:`, err);
  return xrpcError(c, 500, "InternalServerError", "could not decide");
}

/** Bardcast as a managing app of atproto Spaces, and AT Protocol sign-in. */
export function atprotoRoutes(app: Hono, svc: CoreServices): void {
  /**
   * `com.atproto.managedspace.checkAccess`: a space host asks whether an
   * account may read or write a space that names Bardcast as its managing app
   * (`com.atproto.managedspace.policy`). Service auth only, signed as the
   * space's authority, with `aud` = Bardcast's `managingApp` reference and
   * `lxm` = this method.
   *
   * Only 200 is an answer. Every other status, and a timeout, the host reports
   * as `UpstreamFailure`, which is not a denial: so this route never answers
   * `{ read: false, write: false }` for anything but a decision.
   */
  app.get(`/xrpc/${CHECK_ACCESS}`, async (c) => {
    const managing = svc.managingApp;
    if (!managing) return xrpcError(c, 501, "MethodNotImplemented", "Bardcast manages no spaces here yet");

    const auth = c.req.header("authorization");
    if (!auth?.startsWith("Bearer ")) return xrpcError(c, 401, "AuthenticationRequired", "service auth required");
    let iss: string;
    try {
      ({ iss } = await managing.serviceAuth.verify(auth.slice("Bearer ".length), {
        aud: managingAppRef(managing.appDid),
        lxm: CHECK_ACCESS,
      }));
    } catch (err) {
      if (err instanceof ServiceAuthError) return xrpcError(c, 401, err.code, err.message);
      return couldNotDecide(c, err);
    }

    const space = parseSpaceRef(c.req.query("space") ?? "");
    if (!space) return xrpcError(c, 400, "InvalidRequest", "space must be a space reference");
    const repo = c.req.query("repo");
    if (repo !== undefined && !Did.safeParse(repo).success) return xrpcError(c, 400, "InvalidRequest", "repo must be a DID");
    // Only the space's own authority (its host signs as it) may ask about it.
    if (iss !== space.authority) return xrpcError(c, 403, "NotAuthorized", "only the space's authority may check access to it");

    const clientId = c.req.query("clientId");
    try {
      return c.json(
        await checkSpaceAccess(svc, {
          space,
          appDid: managing.appDid,
          ...(repo !== undefined ? { repo } : {}),
          ...(clientId !== undefined ? { clientId } : {}),
        }),
      );
    } catch (err) {
      return couldNotDecide(c, err);
    }
  });

  // AT-Proto OAuth routes
  if (svc.identity instanceof AtprotoIdentityProvider) {
    app.route("/atproto", svc.identity.routes());
  }
}
