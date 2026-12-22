/**
 * Where the orchestrator is. In production every app is served from its origin
 * (root wrangler.jsonc), so the sign-in cookie applies and URLs are relative;
 * `vite dev` talks to the local Node service.
 */
export const ORCHESTRATOR = (import.meta.env["VITE_ORCHESTRATOR_URL"] as string | undefined) ?? (import.meta.env.DEV ? "http://127.0.0.1:8787" : "");
