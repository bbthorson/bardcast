import { z } from "zod";

/** What an alert can be about. Players choose each one, per device. */
export const AlertKind = z.enum(["episode", "question", "secret"]);
export type AlertKind = z.infer<typeof AlertKind>;

/** A device a player turned alerts on for: what its browser hands over when it subscribes. App state. */
export const PushSubscription = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({
    /** The browser's public key: 65 bytes, base64url. */
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}=?$/),
    /** Its shared secret: 16 bytes, base64url. */
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}(==)?$/),
  }),
  /** What the player asked to hear about here. */
  kinds: z.array(AlertKind).max(AlertKind.options.length).optional(),
});
export type PushSubscription = z.infer<typeof PushSubscription>;
