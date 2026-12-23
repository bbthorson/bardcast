import { z } from "zod";

/** Someone who may host campaigns. App state, never a record: it's about Bardcast, not about them. */
export const Host = z.object({
  did: z.string().startsWith("did:"),
  /** What they were called when they were added. The DID is who they are. */
  handle: z.string(),
  addedAt: z.string(),
});
export type Host = z.infer<typeof Host>;

/** Adding someone, by the handle they go by now. */
export const AddHost = z.object({ handle: z.string().trim().min(3).max(300) });
