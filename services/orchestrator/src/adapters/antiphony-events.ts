import type { AntiphonyClient } from "@phonicfactory/antiphony-client";
import { extractAtprotoMultikey, verifyWebhookSignature, WEBHOOK_EVENT_TYPES, WebhookEventSchema } from "@phonicfactory/antiphony-shared";
import type { AntiphonyEvents, AntiphonyNews } from "../ports/antiphony-events.js";

/** Where Antiphony sends them (routes/antiphony.ts). */
export const ANTIPHONY_EVENTS_PATH = "/api/antiphony/events";
/** Older than this and it's somebody playing back an old one. Antiphony stops trying within seconds. */
const FRESH_MS = 5 * 60 * 1000;
/** A key that doesn't fit may have been replaced, so look again, but not for every forgery. */
const KEY_AGAIN_MS = 60 * 1000;

export interface AntiphonyWebhooksConfig {
  client: Pick<AntiphonyClient, "registerTenant">;
  /** Where Antiphony is: its DID document has the key it signs with. */
  antiphonyBaseUrl: string;
  /** Bardcast, as Antiphony knows it. */
  appDid: string;
  /** Where Bardcast can be reached. */
  origin: string;
  clock: () => Date;
  fetchImpl?: typeof fetch;
}

/** Antiphony's signed webhooks (its `specs/enrichment-webhooks.md`). */
export class AntiphonyWebhooks implements AntiphonyEvents {
  private key: { value: string; at: number } | undefined;

  constructor(private readonly config: AntiphonyWebhooksConfig) {}

  async subscribe(): Promise<void> {
    await this.config.client.registerTenant({ webhookUrl: new URL(ANTIPHONY_EVENTS_PATH, this.config.origin).href });
  }

  async read(body: ArrayBuffer, signature: string | undefined): Promise<AntiphonyNews> {
    if (!signature || !(await this.signed(body, signature))) return { kind: "forged" };
    let sent: unknown;
    try {
      sent = JSON.parse(new TextDecoder().decode(body));
    } catch {
      return { kind: "forged" };
    }
    // A kind that came after this was written isn't a mistake.
    const type = (sent as { type?: unknown } | null)?.type;
    if (!(WEBHOOK_EVENT_TYPES as readonly unknown[]).includes(type)) return { kind: "other" };
    const { data: event } = WebhookEventSchema.safeParse(sent);
    if (!event || event.originAppId !== this.config.appDid) return { kind: "forged" };
    if (Math.abs(this.config.clock().getTime() - Date.parse(event.occurredAt)) > FRESH_MS) return { kind: "forged" };
    return event.type === "stage.settled" && event.stage === "transcribe" ? { kind: "heard", uri: event.uri } : { kind: "other" };
  }

  private async signed(rawBody: ArrayBuffer, signatureHeader: string): Promise<boolean> {
    const fits = async (publicKey: string) => verifyWebhookSignature({ publicKey, rawBody, signatureHeader }).catch(() => false);
    const known = this.key;
    if (known && (await fits(known.value))) return true;
    const now = this.config.clock().getTime();
    if (known && now - known.at < KEY_AGAIN_MS) return false;
    const value = await this.fetchKey();
    this.key = { value, at: now };
    return value !== known?.value && fits(value);
  }

  private async fetchKey(): Promise<string> {
    const { fetchImpl = (...args: Parameters<typeof fetch>) => globalThis.fetch(...args), antiphonyBaseUrl } = this.config;
    const res = await fetchImpl(new URL("/.well-known/did.json", antiphonyBaseUrl).href, { signal: AbortSignal.timeout(2_000) });
    const key = res.ok ? extractAtprotoMultikey(await res.json()) : null;
    if (!key) throw new Error(`Antiphony's DID document answered ${res.status} without a signing key`);
    return key;
  }
}
