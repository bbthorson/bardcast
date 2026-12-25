import type { ChatPost } from "@bardcast/domain";
import { describe, expect, it } from "vitest";
import { joinPages, notesIn } from "./chat.js";

const at = (n: number): ChatPost => ({ key: `q${n}`, kind: "question", at: `2026-01-0${n}` });
const table: ChatPost = { key: "table", kind: "table", at: "2026-01-09" };
const keys = (posts: ChatPost[]) => posts.map((p) => p.key);

describe("putting what's new in a chat with what's here", () => {
  it("keeps what was read further back, and the table only once", () => {
    const joined = joinPages({ posts: [at(1), at(2), at(3), table], older: "2026-01-01" }, { posts: [at(3), at(4), table], older: "2026-01-03" });
    expect(keys(joined.posts)).toEqual(["q1", "q2", "q3", "q4", "table"]);
    expect(joined.older).toBe("2026-01-01");
  });

  it("starts afresh when there's a gap, rather than hide it", () => {
    const joined = joinPages({ posts: [at(1), at(2), table] }, { posts: [at(5), at(6), table], older: "2026-01-05" });
    expect(keys(joined.posts)).toEqual(["q5", "q6", "table"]);
    expect(joined.older).toBe("2026-01-05");
  });

  it("takes the new page whole when that's everything", () => {
    expect(keys(joinPages({ posts: [at(1)] }, { posts: [at(2)] }).posts)).toEqual(["q2"]);
  });

  it("plays each post and then what was said under it", () => {
    const note = (uri: string, audioUrl?: string) => ({ uri, player: "p", createdAt: "", ...(audioUrl ? { audioUrl } : {}) });
    const post: ChatPost = { key: "a", kind: "answer", at: "", note: note("a", "x"), replies: { count: 2, latest: [note("b", "x"), note("c")] } };
    expect(notesIn([post, { ...post, key: "d", note: note("d", "x"), replies: undefined }]).map((n) => n.uri)).toEqual(["a", "b", "d"]);
  });
});
