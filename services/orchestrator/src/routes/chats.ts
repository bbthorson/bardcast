import { ChatsResponse, InviteResponse, StartedGroupResponse, LeavingPreview, MAX_LINE_UPLOAD_BYTES } from "@bardcast/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { CoreServices } from "../ports/index.js";
import { chatsOf, chatWith, deleteChat, leaveChat, leaveLine, makeInvite, myLine, previewLeavingChat, renameChat, setAdmin, sitAtTheFire, startGroup, takeLineDown } from "../use-cases/index.js";
import { respond } from "./respond.js";
import { audioBodyLimit, LeaveSchema, passOn, refusal, resolvePlayer, seeItThrough, validateAudioBlob } from "./shared.js";

const RenameSchema = z.object({ name: z.string().trim().min(1).max(200) });
const StartSchema = RenameSchema.extend({ characterId: z.string().min(1).max(200) });
const FireSchema = z.object({ there: z.boolean() });
const AdminSchema = z.object({ admin: z.boolean() });

/** A group of friends and what they play (docs/chats.md). To anyone who isn't in one, it isn't there. */
export function chatsRoutes(app: Hono, svc: CoreServices): void {
  const signedIn = async (c: Context, work: (did: `did:${string}`) => Promise<Response>): Promise<Response> => {
    const player = await resolvePlayer(c, svc);
    if (!player) return c.json({ error: "unauthorized", message: "Sign-in required." }, 401);
    try {
      return await work(player.did as `did:${string}`);
    } catch (err) {
      return refusal(c, err);
    }
  };
  /** The same, with something sent. */
  const sent = <T>(c: Context, schema: z.ZodType<T>, work: (by: `did:${string}`, body: T) => Promise<Response>) =>
    signedIn(c, async (by) => {
      const parsed = schema.safeParse(await c.req.json().catch(() => null));
      return parsed.success ? work(by, parsed.data) : c.json({ error: "validation_failed", issues: parsed.error.issues }, 400);
    });

  app.get("/api/chats", (c) => signedIn(c, async (did) => respond(c, ChatsResponse, { chats: await chatsOf(svc, did) })));

  app.post("/api/chats", (c) => sent(c, StartSchema, async (did, { name, characterId }) => respond(c, StartedGroupResponse, await startGroup(svc, { did, name, characterId }), 201)));

  app.put("/api/chats/:chatId", (c) =>
    sent(c, RenameSchema, async (by, { name }) => {
      await renameChat(svc, { chatId: c.req.param("chatId"), by, name });
      return c.body(null, 204);
    }),
  );

  app.delete("/api/chats/:chatId", (c) =>
    signedIn(c, async (by) => {
      await deleteChat(svc, { chatId: c.req.param("chatId"), by });
      return c.body(null, 204);
    }),
  );

  app.post("/api/chats/:chatId/invites", (c) =>
    signedIn(c, async (by) => {
      const chat = await chatWith(svc, c.req.param("chatId"), by, { admin: true });
      const code = await makeInvite(svc, chat.id, by);
      return code ? respond(c, InviteResponse, { code }, 201) : c.json({ error: "forbidden", message: "Only the group's admin can invite people." }, 403);
    }),
  );

  // Whether your own character may be seen by whoever opens an invite.
  app.put("/api/chats/:chatId/fire", (c) =>
    sent(c, FireSchema, async (did, { there }) => {
      await sitAtTheFire(svc, { chatId: c.req.param("chatId"), did, there });
      return c.body(null, 204);
    }),
  );

  // A line for whoever opens one: hear your own again, leave one, take it down.
  app.get("/api/chats/:chatId/fire/line", (c) =>
    signedIn(c, async (did) => passOn(c, await myLine(svc, { chatId: c.req.param("chatId"), did, ...(c.req.header("range") ? { range: c.req.header("range")! } : {}) }))),
  );

  app.post("/api/chats/:chatId/fire/line", audioBodyLimit, (c) =>
    signedIn(c, async (did) => {
      const audio = (await c.req.formData().catch(() => null))?.get("audio");
      if (!(audio instanceof Blob)) return c.json({ error: "validation_failed", message: "audio file is required" }, 400);
      const wrong = validateAudioBlob(audio);
      if (wrong) return c.json({ error: "validation_failed", message: wrong }, 400);
      if (audio.size > MAX_LINE_UPLOAD_BYTES) return c.json({ error: "payload_too_large", message: "That's too long for the fire. Ten seconds is the most." }, 413);
      await seeItThrough(c, leaveLine(svc, { chatId: c.req.param("chatId"), did, audio }));
      return c.body(null, 204);
    }),
  );

  app.delete("/api/chats/:chatId/fire/line", (c) =>
    signedIn(c, async (did) => {
      await takeLineDown(svc, { chatId: c.req.param("chatId"), did });
      return c.body(null, 204);
    }),
  );

  app.put("/api/chats/:chatId/members/:did", (c) =>
    sent(c, AdminSchema, async (by, { admin }) => {
      await setAdmin(svc, { chatId: c.req.param("chatId"), by, did: c.req.param("did"), admin });
      return c.body(null, 204);
    }),
  );

  // Somebody leaves, or an admin takes them out. Whoever it is, first what would go.
  app.get("/api/chats/:chatId/members/:did/leaving", (c) =>
    signedIn(c, async (by) => respond(c, LeavingPreview, await previewLeavingChat(svc, { chatId: c.req.param("chatId"), by, did: c.req.param("did") }))),
  );

  app.post("/api/chats/:chatId/members/:did/leave", (c) =>
    sent(c, LeaveSchema, async (by, { deleteRecordings }) => {
      const did = c.req.param("did") as `did:${string}`;
      await seeItThrough(c, leaveChat(svc, { chatId: c.req.param("chatId"), by, did, deleteRecordings: deleteRecordings === true }));
      return c.body(null, 204);
    }),
  );
}
