import type { Answer } from "@bardcast/app-kit";
import type { OpenerId } from "@bardcast/domain";

/**
 * The answer someone gives in the mist, before they've signed in. Signing in
 * leaves the page, so it waits in this browser's own storage: until it's sent
 * (SessionZero), they turn back, or an hour goes by. It goes nowhere else.
 */
const DB = "bardcast.first-answer";
const STORE = "answer";
const KEY = "it";
const KEEP_MS = 60 * 60 * 1000;

/** Whether they spoke or typed: nobody in the story should say they heard somebody who typed. */
export const answeredVia = (answer: Answer): "voice" | "text" => (answer.audio ? "voice" : "text");

/** Bytes, not a Blob: some browsers won't store one. */
type Held = { at: number; /** Which question it answers. */ opener?: OpenerId; text?: string; audio?: { bytes: ArrayBuffer; type: string } };

async function within<T>(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const asked = ask(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(asked.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const firstAnswer = {
  /** Throws, in words for them, if this browser won't keep it. */
  async hold(answer: Answer, opener: OpenerId): Promise<void> {
    const held: Held = {
      at: Date.now(),
      opener,
      ...(answer.text ? { text: answer.text } : {}),
      ...(answer.audio ? { audio: { bytes: await answer.audio.arrayBuffer(), type: answer.audio.type } } : {}),
    };
    try {
      await within("readwrite", (s) => s.put(held, KEY));
    } catch {
      throw new Error("This browser won't keep your answer while you sign in. Sign in first, and you'll be asked again.");
    }
  },

  /** What's waiting, if anything. One that's too old is thrown away here. */
  async held(): Promise<{ opener: OpenerId; answer: Answer } | null> {
    try {
      const held = (await within("readonly", (s) => s.get(KEY))) as Held | undefined;
      if (!held) return null;
      if (Date.now() - held.at > KEEP_MS) {
        await this.drop();
        return null;
      }
      const { text, audio, opener = "nobody" } = held;
      if (audio) return { opener, answer: { audio: new Blob([audio.bytes], { type: audio.type }), ...(text ? { text } : {}) } };
      return text ? { opener, answer: { text } } : null;
    } catch {
      return null;
    }
  },

  async drop(): Promise<void> {
    await within("readwrite", (s) => s.delete(KEY)).catch(() => undefined);
  },
};
