import { StubNarrativeWriter } from "../adapters/stub-narrative-writer.js";
import { InMemoryStore } from "../adapters/in-memory-store.js";
import { StubAudioRenderer } from "../adapters/stub-audio-renderer.js";
import { StubDecisionModel } from "../adapters/stub-decision-model.js";
import { describe, expect, it } from "vitest";
import type { CoreServices } from "../ports/index.js";
import { PlayerRepoError } from "../ports/player-repo.js";
import type { SpaceRecording } from "../ports/player-space.js";
import { advanceCreation, answerCreation, discardCreation, startCreation } from "./creation.js";
import { recheckOwnSpaces } from "./own-space.js";
import { creationSamples } from "./voice.js";

const ALICE = "did:plc:alice" as const;
const SPACE = `at:space/${ALICE}/app.bardcast.space.player/3kspace`;
const ANTIPHONYS = "at:space/did:web:bardcast.app/app.bardcast.space.player/did:plc:alice";
const audio = new Blob(["voice"], { type: "audio/webm" });

/** Alice's account, and what Antiphony has of it. */
function world() {
  const account = new Map<string, string>();
  const copies = new Map<string, SpaceRecording>();
  const withAntiphony: string[] = [];
  const passes: string[] = [];
  /** What goes wrong, if anything. */
  const broken: { save?: Error | "refused"; take?: Error; remove?: Error; pass?: Error } = {};
  let n = 0;
  const svc = {
    store: new InMemoryStore(),
    narrative: new StubNarrativeWriter(),
    audio: new StubAudioRenderer(),
    decisions: new StubDecisionModel(),
    clock: () => new Date(Date.UTC(2026, 11, 24, 0, 0, n++)),
    antiphony: {
      ensureSpace: async () => {},
      createPrompt: async ({ title }: { title: string }) => ({ uri: `${ANTIPHONYS}/did:web:bardcast.app/dev.antiphony.audio.post/p${++n}`, cid: "bafyp", postId: "p", title, createdAt: "" }),
      createReply: async () => {
        const uri = `${ANTIPHONYS}/${ALICE}/dev.antiphony.audio.post/r${++n}`;
        withAntiphony.push(uri);
        return uri;
      },
      listReplies: async () => withAntiphony.map((uri) => ({ uri, transcription: "pending" })),
      playbackUrl: async (uri: string) => `https://antiphony/${uri}`,
    },
    ownSpace: {
      account: {
        save: async ({ title }: { title: string }) => {
          if (broken.save === "refused") return null;
          if (broken.save) throw broken.save;
          const uri = `${SPACE}/${ALICE}/dev.antiphony.audio.post/a${++n}`;
          account.set(uri, title);
          return { uri, cid: "bafya" };
        },
        remove: async ({ uri }: { uri: string }) => {
          if (broken.remove) throw broken.remove;
          account.delete(uri);
        },
        pass: async ({ space }: { space: string }) => {
          if (broken.pass) throw broken.pass;
          passes.push(space);
          return `pass to ${space}`;
        },
      },
      antiphony: {
        take: async ({ uri, pass }: { uri: string; pass: string }) => {
          if (broken.take) throw broken.take;
          if (pass !== `pass to ${SPACE}`) throw new Error("wrong pass");
          copies.set(uri, { transcription: "pending" });
        },
        read: async (uri: string) => copies.get(uri) ?? null,
        forget: async (uri: string) => void copies.delete(uri),
        spaces: async () => [SPACE],
        recheck: async () => [...copies.keys()].filter((uri) => !account.has(uri)).forEach((uri) => copies.delete(uri)),
      },
    },
  } as unknown as CoreServices;
  const failures = async () => (await svc.store.listFailures()).map((f) => f.kind);
  return { svc, account, copies, withAntiphony, passes, broken, failures };
}

async function answered(w: ReturnType<typeof world>) {
  const { id } = await startCreation(w.svc, { did: ALICE });
  const view = await answerCreation(w.svc, { id, did: ALICE, audio });
  return { id, reply: view.creation.turns[0]!.reply! };
}

describe("recordings in the player's own account", () => {
  it("saves an answer there, with the question it answers, and carries on once Antiphony has the words", async () => {
    const w = world();
    const { id, reply } = await answered(w);
    expect([...w.account]).toEqual([[reply.uri, "Who are you when nobody's watching?"]]);
    expect(w.withAntiphony).toEqual([]);

    expect((await advanceCreation(w.svc, { id, did: ALICE })).creation.turns).toHaveLength(1);
    w.copies.set(reply.uri!, { transcription: "ready", transcript: "Nobody at all.", audioUrl: "https://signed/1" });
    const { creation } = await advanceCreation(w.svc, { id, did: ALICE });
    expect(creation.turns[0]!.reply!.transcript).toBe("Nobody at all.");
    expect(creation.turns).toHaveLength(2);
    expect(await creationSamples(w.svc, ALICE)).toEqual(["https://signed/1"]);
  });

  it("stays with Antiphony when their account can't take it, and that's no failure", async () => {
    const w = world();
    w.broken.save = "refused";
    const { reply } = await answered(w);
    expect(w.withAntiphony).toEqual([reply.uri]);
    w.broken.save = new PlayerRepoError("unauthorized", "signed out");
    await answered(w);
    expect(w.withAntiphony).toHaveLength(2);
    expect(await w.failures()).toEqual([]);
  });

  it("falls back to Antiphony when something breaks partway, leaving nothing in the account", async () => {
    const w = world();
    w.broken.take = new Error("couldn't open the space");
    const { reply } = await answered(w);
    expect(w.withAntiphony).toEqual([reply.uri]);
    expect(w.account.size).toBe(0);
    expect(await w.failures()).toEqual(["recording"]);
  });

  it("asks again if they delete it before it's been heard, and drops one they answer over", async () => {
    const w = world();
    const { id, reply } = await answered(w);
    w.copies.delete(reply.uri!);
    expect((await advanceCreation(w.svc, { id, did: ALICE })).creation.turns[0]!.reply).toMatchObject({ unheard: true });
    const again = await answerCreation(w.svc, { id, did: ALICE, audio });
    expect([...w.account.keys()]).toEqual([again.creation.turns[0]!.reply!.uri]);
  });

  it("deletes them everywhere when the character is thrown away, or keeps the character to try again", async () => {
    const w = world();
    const { id } = await answered(w);
    w.broken.remove = new PlayerRepoError("unauthorized", "signed out");
    await expect(discardCreation(w.svc, { id, did: ALICE })).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("Sign out and in again") });
    expect(await w.svc.store.getCreation(id)).not.toBeNull();

    delete w.broken.remove;
    await discardCreation(w.svc, { id, did: ALICE });
    expect([w.account.size, w.copies.size]).toEqual([0, 0]);
    expect(await w.svc.store.getCreation(id)).toBeNull();
  });

  it("drops Antiphony's copy of one deleted from the account, and waits for someone signed out", async () => {
    const w = world();
    const { reply } = await answered(w);
    w.account.clear();
    w.broken.pass = new PlayerRepoError("unauthorized", "signed out");
    await recheckOwnSpaces(w.svc);
    expect(w.copies.has(reply.uri!)).toBe(true);
    expect(await w.failures()).toEqual([]);
    delete w.broken.pass;
    await recheckOwnSpaces(w.svc);
    expect(w.copies.size).toBe(0);
  });
});
