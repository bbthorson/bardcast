import {
  evaluateParty,
  thresholdsOf,
  type CharacterSignal,
  type PartyReadiness,
  type ReadinessThresholds,
} from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { SeatError, tableCharacterIds } from "./seats.js";
import { resolveCharacterVoice } from "./voice.js";

/**
 * Step 3 of the loop: the readiness gate. Loads every party character's signal
 * (the seat at THIS campaign; behavior and voice are durable) and asks @bardcast/domain whether the campaign can generate its next chapter.
 * The DM console polls this to show per-character progress and the "what to
 * prompt next" hint; the answer also gates `generateChapter`.
 */
export async function checkReadiness(
  svc: CoreServices,
  /** Without `thresholds`, the level the campaign's DM chose. */
  input: { campaignId: string; characterIds: string[]; thresholds?: ReadinessThresholds },
): Promise<PartyReadiness> {
  const allowed = await tableCharacterIds(svc, input.campaignId);
  for (const id of input.characterIds) {
    if (!allowed.has(id)) {
      throw new SeatError(`Character ${id} is not at this table.`, "forbidden");
    }
  }

  const party: Record<string, CharacterSignal> = {};

  for (const id of input.characterIds) {
    const [seat, behavior, voice] = await Promise.all([
      svc.store.getSeat(input.campaignId, id),
      svc.store.getBehavior(id),
      resolveCharacterVoice(svc, id),
    ]);
    party[id] = {
      seat: seat ?? undefined,
      behavior: behavior ?? undefined,
      voice: voice ?? undefined,
    };
  }

  return evaluateParty(party, input.thresholds ?? thresholdsOf(await svc.store.getCampaign(input.campaignId)));
}
