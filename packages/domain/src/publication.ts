import { z } from "zod";
import { Did, IsoDateTime } from "./ids.js";

/**
 * A character's copy in its player's own account: what they agreed to, and how
 * far it's got (services/orchestrator use-cases/publish-character.ts). App
 * state, one per character. No row means the player hasn't been asked, or
 * hasn't said yes: records there are public, so nothing is sent without one.
 */
export const Publication = z.object({
  player: Did,
  /** When they said yes to it being public. */
  agreedAt: IsoDateTime,
  /** `sign_in`: their account won't let us write until they sign in again. */
  state: z.enum(["pending", "done", "sign_in"]),
  /** The sheet versions already in their account, by URI. Each is sent once: if they delete one, it stays deleted. */
  sheets: z.array(z.string()),
  /** Tries since it last worked. */
  tries: z.number().int(),
  /** Not before this. */
  retryAt: IsoDateTime,
});
export type Publication = z.infer<typeof Publication>;

/**
 * Where a player's character stands with their own account. `ask`: only
 * Bardcast has it, because they haven't agreed to it being public.
 */
export const AccountCopy = z.enum(["ask", "saving", "saved", "sign_in"]);
export type AccountCopy = z.infer<typeof AccountCopy>;
