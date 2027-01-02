import {
  AccountCopyResponse,
  CharacterDetail,
  openBehavior,
  isLesson,
  LessonsResponse,
  OwnCharactersResponse,
  type PlayedSeat,
  playOwnSheet,
  playSeat,
  SealImprint,
  SealResponse,
  TrainVoiceResponse,
  VoiceResponse,
} from "@bardcast/domain";
import type { Hono } from "hono";
import { z } from "zod";
import type { CoreServices } from "../ports/index.js";
import {
  accountCopyOf,
  agreeToPublish,
  charactersOf,
  currentSheet,
  getVoiceProfile,
  grantVoiceConsent,
  linkVoicePvc,
  publishAfterSignIn,
  publishCharacter,
  resolveCharacterVoice,
  revokeVoice,
  trainVoiceIvc,
  VoiceError,
  tableCharacterIds,
} from "../use-cases/index.js";
import { respond } from "./respond.js";
import { afterAnswering, requireCampaignMember, resolvePlayer } from "./shared.js";

const LinkPvcSchema = z.object({
  sharingLink: z.string().min(1).max(500),
});

const TrainIvcSchema = z.object({
  force: z.boolean().optional(),
});

const VOICE_ERROR_STATUS = { conflict: 409, invalid: 400 } as const;

/** What belongs to a player: their characters, seal and voice. */
export function playersRoutes(app: Hono, svc: CoreServices): void {
  // The signed-in player's characters that can take a seat.
  app.get("/api/characters", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const characters = await charactersOf(svc, player.did);
    // They're here, so they may have signed in since their account last refused us.
    afterAnswering(c, publishAfterSignIn(svc, characters.flatMap((own) => (own.account === "sign_in" ? [own.id] : []))));
    return respond(c, OwnCharactersResponse, { characters });
  });

  // The player says yes to a character being public in their own account. Asking again tries again.
  app.post("/api/characters/:id/account", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const characterId = c.req.param("id");
    if (!(await agreeToPublish(svc, { characterId, did: player.did }))) {
      return c.json({ error: "not_found", message: "We can't put that character in your account." }, 404);
    }
    await publishCharacter(svc, characterId);
    return respond(c, AccountCopyResponse, { account: (await accountCopyOf(svc, characterId)) ?? "saving" });
  });

  // Character detail within a campaign (profile + owned sheet + this campaign's seat + behavior + voice)
  app.get("/api/campaigns/:campaignId/characters/:characterId", async (c) => {
    const campaignId = c.req.param("campaignId");
    const characterId = c.req.param("characterId");

    const access = await requireCampaignMember(c, svc, campaignId);
    if (access instanceof Response) return access;

    const seated = await tableCharacterIds(svc, campaignId);
    if (!seated.has(characterId)) {
      return c.json({ error: "not_found", message: `Character ${characterId} is not in this campaign.` }, 404);
    }

    const [profile, sheet, seat, storedBehavior, voice, allActions, chapters] = await Promise.all([
      svc.store.getCharacter(characterId),
      currentSheet(svc, characterId).then((v) => v?.sheet ?? null),
      svc.store.getSeat(campaignId, characterId),
      svc.store.getBehavior(characterId),
      resolveCharacterVoice(svc, characterId),
      svc.store.listActions(campaignId),
      svc.store.listChapters(campaignId),
    ]);

    if (!profile) {
      return c.json({ error: "not_found", message: `Character ${characterId} not found` }, 404);
    }

    // Quotes come from what a player said, some of it only to a DM. Everyone but
    // the player sees the rest: behavior follows the character between campaigns,
    // so even this DM may not be the one it was said to.
    const owner = profile.player ?? characterId;
    const mine = owner === access.player.did;
    const behavior = storedBehavior && { ...(mine ? storedBehavior : openBehavior(storedBehavior)) };
    delete behavior?.privateExemplars;

    let played: PlayedSeat | null = seat ? playSeat(seat) : null;
    if (!played && sheet) played = playOwnSheet(sheet);

    const chapterByUri = new Map(
      chapters.map((ch) => [
        `at://chapter.${campaignId}.${ch.index}`,
        { title: ch.title, storyDate: ch.storyDate },
      ]),
    );
    const charUris = new Set([`at://${characterId}`, ...(seat ? [seat.character] : [])]);
    const actions = allActions
      .filter(
        ({ action }) =>
          charUris.has(action.actor) || action.effects.some((effect) => charUris.has(effect.target)),
      )
      .map(({ uri, action }) => {
        const ch = chapterByUri.get(action.chapter);
        return {
          uri,
          action,
          ...(ch?.title ? { chapterTitle: ch.title } : {}),
          ...(ch?.storyDate ? { storyDate: ch.storyDate } : {}),
        };
      });

    const [imprint, handles] = await Promise.all([svc.store.getSealImprint(owner), svc.store.getHandles([owner])]);
    const handle = handles.get(owner);
    return respond(c, CharacterDetail, { characterId, profile, ...(handle ? { handle } : {}), sheet, seat, played, behavior, voice, actions, imprint });
  });

  app.get("/api/seal", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    return respond(c, SealResponse, { imprint: await svc.store.getSealImprint(player.did) });
  });

  app.post("/api/seal", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const parsed = z.object({ imprint: SealImprint }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    await svc.store.putSealImprint(player.did, parsed.data.imprint);
    return c.body(null, 204);
  });

  // What they've been shown about the chat, so nothing explains itself twice, on any device.
  app.get("/api/lessons", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    return respond(c, LessonsResponse, { learned: await svc.store.getLessons(player.did) });
  });

  app.put("/api/lessons/:lesson", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const lesson = c.req.param("lesson");
    if (!isLesson(lesson)) return c.json({ error: "not_found", message: "There's no such lesson." }, 404);
    await svc.store.learnLesson(player.did, lesson);
    return c.body(null, 204);
  });

  app.get("/api/voice", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const profile = await getVoiceProfile(svc, { did: player.did as `did:${string}` });
    return respond(c, VoiceResponse, { profile });
  });

  app.post("/api/voice/consent", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const profile = await grantVoiceConsent(svc, { did: player.did as `did:${string}` });
    return respond(c, VoiceResponse, { profile });
  });

  app.post("/api/voice/pvc", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const raw = await c.req.json().catch(() => null);
    const parsed = LinkPvcSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }
    try {
      const profile = await linkVoicePvc(svc, {
        did: player.did as `did:${string}`,
        sharingLink: parsed.data.sharingLink,
      });
      return respond(c, VoiceResponse, { profile });
    } catch (err) {
      if (err instanceof VoiceError) {
        return c.json({ error: err.code, message: err.message }, VOICE_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  app.post("/api/voice/ivc", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const raw = await c.req.json().catch(() => ({}));
    const parsed = TrainIvcSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    }
    try {
      const result = await trainVoiceIvc(svc, {
        did: player.did as `did:${string}`,
        ...(parsed.data.force !== undefined ? { force: parsed.data.force } : {}),
      });
      return respond(c, TrainVoiceResponse, result);
    } catch (err) {
      if (err instanceof VoiceError) {
        return c.json({ error: err.code, message: err.message }, VOICE_ERROR_STATUS[err.code]);
      }
      throw err;
    }
  });

  app.delete("/api/voice", async (c) => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    const profile = await revokeVoice(svc, { did: player.did as `did:${string}` });
    return respond(c, VoiceResponse, { profile });
  });
}
