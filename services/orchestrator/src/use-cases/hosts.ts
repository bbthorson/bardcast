import type { Host } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";

/** Whether they run Bardcast (`BARDCAST_OPERATORS`). */
export const isOperator = (svc: Pick<CoreServices, "operators">, did: string | undefined): boolean => Boolean(did && svc.operators?.some((o) => o === did));

/**
 * Whether they may host a campaign, and have its chapters written and voiced,
 * which Bardcast pays for. Whoever runs Bardcast always may, and says who else.
 * Playing in one is open to anybody its DM invites.
 */
export async function mayHost(svc: Pick<CoreServices, "store" | "operators" | "hostsByInvitation">, did: string): Promise<boolean> {
  return !svc.hostsByInvitation || isOperator(svc, did) || (await svc.store.isHost(did));
}

/** Null when nobody goes by that handle. */
export async function addHost(svc: CoreServices, handle: string): Promise<Host | null> {
  const account = await svc.identity.findAccount(handle);
  if (!account) return null;
  const host: Host = { ...account, addedAt: svc.clock().toISOString() };
  await svc.store.putHost(host);
  return host;
}
