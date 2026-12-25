import type { CoreServices } from "../ports/index.js";

/** Have whoever is watching this campaign, or character being made, look again. Best effort: the app checks back too. */
export async function changed(svc: Pick<CoreServices, "live">, id: string): Promise<void> {
  await svc.live?.changed(id).catch((err: unknown) => console.warn("[live] couldn't tell whoever's watching:", err));
}
