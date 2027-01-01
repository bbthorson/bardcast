import { BouncerClient, createServiceAuthBouncerTransport } from "@phonicfactory/bouncer-client";
import { BOUNCER_SERVICE_ID } from "@phonicfactory/bouncer-shared";
import type { SpaceAccessList, SpacePolicies } from "../ports/space-policies.js";

/** Somebody joining is waiting for this, and what fails is tried again (use-cases/access-changes.ts). */
const TIMEOUT_MS = 5000;

/** Bouncer as a space's managing app: what its host resolves to ask who may come in. */
export const bouncerRef = (bouncerDid: string): string => `${bouncerDid}#${BOUNCER_SERVICE_ID}`;

/** Policies at Bouncer (github.com/phonicfactory/bouncer), set as Bardcast. Bouncer lets it for `app.bardcast.space.*` alone. */
export class BouncerSpacePolicies implements SpacePolicies {
  private readonly client: BouncerClient;

  constructor(config: { bouncerDid: `did:web:${string}`; sign: (lxm: string) => Promise<string>; fetch?: typeof fetch }) {
    const send = config.fetch ?? ((input, init) => fetch(input, init));
    this.client = new BouncerClient({
      transport: createServiceAuthBouncerTransport({
        baseUrl: `https://${config.bouncerDid.slice("did:web:".length)}`,
        getToken: config.sign,
        fetchImpl: (input, init) => send(input, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }),
      }),
    });
  }

  async put(space: string, { readers, writers }: SpaceAccessList): Promise<void> {
    await this.client.putSpacePolicy({ kind: "allowlist", spaceRef: space, dids: readers, writerDids: writers, allowWrite: false });
  }

  async delete(space: string): Promise<void> {
    await this.client.deleteSpacePolicy({ spaceRef: space });
  }
}
