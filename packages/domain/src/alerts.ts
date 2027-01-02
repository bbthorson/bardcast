import { z } from "zod";

/** What an alert can be about. Players choose each one, per device. */
export const AlertKind = z.enum(["episode", "question", "answered", "reply", "chat", "secret", "party", "failure"]);
export type AlertKind = z.infer<typeof AlertKind>;

/** What each kind is called where players switch it on and off. A new kind needs only a row here and its wording in the engagement channel. */
export const ALERT_KINDS: Record<AlertKind, { label: string; only?: "dm" | "operator" }> = {
  episode: { label: "New episodes" },
  question: { label: "Questions from your DM" },
  reply: { label: "When someone talks to you" },
  chat: { label: "When a quiet campaign gets talking" },
  answered: { label: "When all your answers are in", only: "dm" },
  secret: { label: "Secrets your players tell you", only: "dm" },
  party: { label: "When a campaign starts, ends or is deleted, or someone joins or leaves" },
  failure: { label: "When something breaks in Bardcast", only: "operator" },
};

/** How long nobody has said anything before the next thing said is worth everybody's phone ringing. */
export const CHAT_QUIET_MS = 3 * 60 * 60 * 1000;

/** The kinds that can reach this player: some are only for a DM, or for whoever runs Bardcast. */
export const alertKindsFor = (who: { dm: boolean; operator: boolean }): AlertKind[] =>
  AlertKind.options.filter((kind) => {
    const { only } = ALERT_KINDS[kind];
    return !only || who[only];
  });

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
