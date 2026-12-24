import type { CreationView } from "@bardcast/domain";
import { describe, expect, it, vi } from "vitest";
import { sqliteD1 } from "../adapters/d1/sqlite-d1.js";
import type { Live } from "../ports/live.js";
import { TEST_USERS, testWorld } from "./index.js";
import { advanceCreation, answerCreation, getCreation, refuseAttribute, replyHeard, startCreation } from "../use-cases/index.js";

const did = TEST_USERS.noor.did;

/** One at a time in this process, noting every change as whoever's watching would see it. */
class TestLive implements Live {
  changes: string[] = [];
  private last: Promise<unknown> = Promise.resolve();
  inTurn<T>(_id: string, work: () => Promise<T>): Promise<T> {
    const mine = this.last.then(work, work);
    this.last = mine.catch(() => undefined);
    return mine;
  }
  async changed(id: string) {
    this.changes.push(id);
  }
}

/** Noor, with a spoken answer in and nobody having heard it yet. */
async function answered() {
  const { svc } = await testWorld({ baseUrl: "http://test", appUrl: "http://app.test", db: sqliteD1() });
  const live = new TestLive();
  svc.live = live;
  const { ownSpace } = svc;
  const read = ownSpace!.antiphony.read.bind(ownSpace!.antiphony);
  let words: string | null = null;
  ownSpace!.antiphony.read = async (uri) => {
    const kept = await read(uri);
    return kept && (words ? { ...kept, transcript: words } : { transcription: "pending" });
  };
  const { id } = await startCreation(svc, { did });
  const me = { id, did };
  const said = await answerCreation(svc, { ...me, audio: new Blob([new Uint8Array(8)], { type: "audio/webm" }) });
  const uri = said.creation.turns[0]!.reply!.uri!;
  live.changes = [];
  return { svc, me, uri, live, transcribed: (w = "I'm an elf ranger.") => void (words = w) };
}

/** What the screen shows at each change. */
function watch(svc: Parameters<typeof getCreation>[0], me: { id: string; did: string }) {
  const seen: CreationView[] = [];
  const changed = svc.live!.changed.bind(svc.live);
  svc.live!.changed = async (id) => {
    await changed(id);
    seen.push(await getCreation(svc, me));
  };
  return seen;
}

describe("a creation somebody's watching", () => {
  it("shows their words, then the question to read, then its voice", async () => {
    const { svc, me, uri, transcribed } = await answered();
    const seen = watch(svc, me);
    transcribed();
    await replyHeard(svc, uri);
    const [heard, read, asking, asked] = seen.map((v) => v.creation);
    expect(seen).toHaveLength(4);
    expect(heard!.turns[0]!.reply!.transcript).toBe("I'm an elf ranger.");
    expect(heard!.turns[0]!.reading).toBeUndefined();
    expect(read!.turns[0]!.reading).toBeDefined();
    expect(read!.asking).toBeUndefined();
    expect(asking!.turns).toHaveLength(1);
    expect(asking!.asking).toMatchObject({ kind: "name" });
    expect(asked!.turns.at(-1)!.question).toBe(asking!.asking!.question);
    expect(asked!.asking).toBeUndefined();
  });

  it("asks once when Antiphony's news and the app come at the same time", async () => {
    const { svc, me, uri, transcribed } = await answered();
    transcribed();
    const renderLine = vi.spyOn(svc.audio, "renderLine");
    await Promise.all([replyHeard(svc, uri), advanceCreation(svc, me), replyHeard(svc, uri)]);
    expect((await getCreation(svc, me)).creation.turns).toHaveLength(2);
    expect(renderLine).toHaveBeenCalledTimes(1);
  });

  it("does nothing for a recording it isn't waiting for", async () => {
    const { svc, uri, live } = await answered();
    await replyHeard(svc, `${uri}x`);
    await replyHeard(svc, "not a uri");
    expect(live.changes).toEqual([]);
  });

  it("takes an answer to a question that has no voice yet", async () => {
    const { svc, me, uri, transcribed } = await answered();
    transcribed();
    const voice = svc.audio.renderLine.bind(svc.audio);
    let speak = () => {};
    const quiet = new Promise<void>((resolve) => (speak = resolve));
    svc.audio.renderLine = async (input) => {
      await quiet;
      return voice(input);
    };
    const moving = replyHeard(svc, uri);
    await vi.waitFor(async () => expect((await getCreation(svc, me)).creation.asking).toBeDefined());
    const answering = answerCreation(svc, { ...me, text: "Tamsin" });
    speak();
    await moving;
    expect((await answering).creation.turns[1]).toMatchObject({ kind: "name", reply: { transcript: "Tamsin" } });
  });

  it("keeps what they change while a question is being written, and asks what's right by then", async () => {
    const { svc, me, uri, transcribed } = await answered();
    transcribed("I'm an elf ranger. I was a soldier.");
    await replyHeard(svc, uri);
    const write = svc.narrative.writeQuestion.bind(svc.narrative);
    let refused = false;
    const about: string[] = [];
    svc.narrative.writeQuestion = async (input) => {
      about.push(input.attribute);
      if (!refused) {
        refused = true;
        await refuseAttribute(svc, { ...me, attribute: "species" });
      }
      return write(input);
    };
    const { creation } = await answerCreation(svc, { ...me, text: "Tamsin" });
    expect(creation.settled.species).toBeUndefined();
    expect(creation.refused?.species).toEqual(["elf"]);
    expect(about).toHaveLength(2);
    expect(creation.turns.at(-1)!.attribute).toBe("species");
  });

  it("voices a question it had already written, rather than writing another", async () => {
    const { svc, me, uri, transcribed } = await answered();
    transcribed();
    await replyHeard(svc, uri);
    const write = vi.spyOn(svc.narrative, "writeQuestion");
    const post = vi.spyOn(svc.antiphony, "createPrompt").mockRejectedValueOnce(new Error("down"));
    await expect(answerCreation(svc, { ...me, text: "Tamsin" })).rejects.toThrow("down");
    const written = (await getCreation(svc, me)).creation.asking!.question;
    const { creation } = await advanceCreation(svc, me);
    expect(creation.turns.at(-1)!.question).toBe(written);
    expect(write).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(2);
  });
});
