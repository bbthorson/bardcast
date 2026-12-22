import type { webcrypto } from "node:crypto";
import type { AlertKind, PushSubscription } from "@bardcast/domain";
import type { Store } from "../ports/index.js";

/**
 * Web Push from a Worker, with nothing but WebCrypto: VAPID (RFC 8292) says who
 * is sending, and aes128gcm (RFC 8291) seals the message so the push service
 * that carries it can't read it.
 */

/** A phone that's been off for a weekend still hears about the episode. */
const TTL_SECONDS = 3 * 24 * 60 * 60;
const SEND_TIMEOUT_MS = 5_000;
const JWT_LIFETIME_SECONDS = 12 * 60 * 60;

/**
 * The browsers' own push services. The endpoint comes from the client and we
 * POST to it, so anything else is refused rather than letting a player point
 * the server at an address of their choosing.
 */
const PUSH_HOSTS = ["fcm.googleapis.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];

export function isPushEndpoint(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const { protocol, hostname, port, username } = new URL(endpoint);
  return protocol === "https:" && port === "" && username === "" && PUSH_HOSTS.some((h) => (h.startsWith(".") ? hostname.endsWith(h) : hostname === h));
}

export interface PushMessage {
  title: string;
  body: string;
  /** Where tapping it goes: a path on Bardcast's own origin. */
  url: string;
  /** What it's about. A second alert with the same tag replaces the first. */
  tag: string;
}

export interface WebPushOptions {
  store: Pick<Store, "listPushSubscriptions" | "deletePushSubscription">;
  /** The `VAPID_PRIVATE_KEY` secret: an ES256 private JWK, as JSON. */
  privateKey: string;
  /** Who a push service should contact about us: an https URL. */
  subject: string;
  fetch?: typeof fetch;
  now?: () => number;
}

export class WebPushSender {
  constructor(private readonly opts: WebPushOptions) {}

  /** What a browser needs to subscribe to us: the public half, uncompressed and base64url. */
  publicKey(): string {
    const { x, y } = JSON.parse(this.opts.privateKey) as webcrypto.JsonWebKey;
    if (!x || !y) throw new Error("VAPID_PRIVATE_KEY must be an ES256 private JWK");
    return toBase64Url(concat(new Uint8Array([4]), fromBase64Url(x), fromBase64Url(y)));
  }

  /** Send to every device a player turned this kind of alert on for. Never throws for a device that can't be reached. */
  async send(to: string, kind: AlertKind, message: PushMessage): Promise<void> {
    const devices = (await this.opts.store.listPushSubscriptions(to)).filter((d) => d.kinds?.includes(kind));
    await Promise.all(
      devices.map(async (device) => {
        try {
          await this.sendTo(device, to, message);
        } catch (err) {
          // The endpoint is as good as a key to that device: log only whose service it was.
          console.warn(`[web-push] ${new URL(device.endpoint).hostname} didn't take an alert:`, err);
        }
      }),
    );
  }

  private async sendTo(device: PushSubscription, player: string, message: PushMessage): Promise<void> {
    const body = await encryptPush(new TextEncoder().encode(JSON.stringify(message)), device.keys);
    const res = await (this.opts.fetch ?? fetch)(device.endpoint, {
      method: "POST",
      headers: {
        authorization: `vapid t=${await this.token(new URL(device.endpoint).origin)}, k=${this.publicKey()}`,
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        ttl: String(TTL_SECONDS),
      },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    // Gone: alerts were turned off, or the browser was. Anything else may be passing.
    if (res.status === 404 || res.status === 410) await this.opts.store.deletePushSubscription(player, device.endpoint);
    else if (!res.ok) throw new Error(`status ${res.status}`);
  }

  private async token(audience: string): Promise<string> {
    const { kty, crv, x, y, d } = JSON.parse(this.opts.privateKey) as webcrypto.JsonWebKey;
    const key = await crypto.subtle.importKey("jwk", { kty, crv, x, y, d } as webcrypto.JsonWebKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const exp = Math.floor((this.opts.now ?? Date.now)() / 1000) + JWT_LIFETIME_SECONDS;
    const encode = (value: object) => toBase64Url(new TextEncoder().encode(JSON.stringify(value)));
    const unsigned = `${encode({ typ: "JWT", alg: "ES256" })}.${encode({ aud: audience, exp, sub: this.opts.subject })}`;
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
    return `${unsigned}.${toBase64Url(new Uint8Array(signature))}`;
  }
}

/** RFC 8291: one aes128gcm record only the subscribed browser can open. `fixed` pins the random parts, for the RFC's test vector. */
export async function encryptPush(
  plaintext: Uint8Array,
  keys: PushSubscription["keys"],
  fixed?: { salt: Uint8Array; pair: webcrypto.CryptoKeyPair },
): Promise<Uint8Array<ArrayBuffer>> {
  const ecdh = { name: "ECDH", namedCurve: "P-256" };
  const theirs = fromBase64Url(keys.p256dh);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const pair = fixed?.pair ?? ((await crypto.subtle.generateKey(ecdh, true, ["deriveBits"])) as webcrypto.CryptoKeyPair);
  const ours = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const theirKey = await crypto.subtle.importKey("raw", theirs, ecdh, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey }, pair.privateKey, 256));

  const text = (s: string) => new TextEncoder().encode(s);
  const secret = await hkdf(shared, fromBase64Url(keys.auth), concat(text("WebPush: info\0"), theirs, ours), 32);
  const contentKey = await hkdf(secret, salt, text("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(secret, salt, text("Content-Encoding: nonce\0"), 12);

  const key = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  // 0x02 marks the last (here, only) record.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(plaintext, new Uint8Array([2]))));
  // Header: salt, record size (4096), our public key's length, our public key.
  return concat(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, sealed);
}

async function hkdf(input: Uint8Array<ArrayBuffer>, salt: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", input, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: concat(salt), info: concat(info) }, key, length * 8));
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}
