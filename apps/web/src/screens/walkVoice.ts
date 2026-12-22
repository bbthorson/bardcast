import { spokenSeconds, VOICE_GOAL_SECONDS, VOICE_MIN_SECONDS, type Creation, type VoiceProfile } from "@bardcast/domain";

/**
 * The answers on the walk are also where a player's voice comes from
 * (docs/character-creation.md, "Their voice, on the way"). Where that has got to:
 *
 * - `ask`: they haven't been asked yet, and now there's a character with a name to ask about.
 * - `growing`: they've said yes, and each spoken answer adds to it.
 * - `build`: the talking's done and there's enough. Build it now.
 * - `later`: the talking's done and there isn't. Their first answers in a campaign finish it.
 * - `built`: they have a voice. It's one per player, so this may be from another character.
 * - `none`: they said not now, or took their voice back.
 */
export type WalkVoice = "ask" | "growing" | "build" | "later" | "built" | "none";

export function walkVoice(creation: Pick<Creation, "status" | "turns" | "name">, profile: VoiceProfile | null, saidNotNow: boolean): WalkVoice {
  if (!profile?.consent) return !profile && !saidNotNow && creation.status === "talking" && creation.name.confirmed ? "ask" : "none";
  if (profile.status !== "unlinked") return "built";
  if (creation.status === "talking") return "growing";
  return spokenSeconds(creation.turns) >= VOICE_MIN_SECONDS ? "build" : "later";
}

/** How much of their voice there is so far, in words. */
export function voiceSoFar(turns: Creation["turns"]): string {
  const seconds = spokenSeconds(turns);
  if (seconds >= VOICE_GOAL_SECONDS) return "We have enough of your voice. The rest makes it better.";
  if (seconds === 0) return "Your voice comes from what you say out loud. About a minute in all does it.";
  return `About ${seconds} seconds of your voice so far. A minute in all does it.`;
}
