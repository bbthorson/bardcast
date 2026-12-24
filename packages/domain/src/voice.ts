import { z } from "zod";
import { IsoDateTime } from "./ids.js";

/** Lifecycle of a player's voice clone. */
export const VoiceStatus = z.enum(["unlinked", "ivc", "pvc"]);
export type VoiceStatus = z.infer<typeof VoiceStatus>;

/**
 * A provider-side model handle (ElevenLabs voiceId) and explicit, revocable
 * consent. App state, never an AT Protocol record: a player's account is
 * public, and this names their voice clone.
 */
export const VoiceProfile = z.object({
  /** Opaque handle to the model held by the VoiceCloner provider (e.g. voice_id). */
  modelRef: z.string().max(300).optional(),
  status: VoiceStatus,
  consent: z.boolean(),
  createdAt: IsoDateTime,
});
export type VoiceProfile = z.infer<typeof VoiceProfile>;

