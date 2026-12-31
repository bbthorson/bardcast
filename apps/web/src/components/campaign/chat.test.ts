import type { ChatPost } from "@bardcast/domain";
import { describe, expect, it } from "vitest";
import { joinPages, notesIn } from "./chat.js";

const at = (n: number): ChatPost => ({ key: `q${n}`, kind: "question", at: `2026-01-0${n}` });
const keys = (posts: ChatPost[]) => posts.map((p) => p.key);

describe("putting what's new in a chat with what's here", () => {
  it("keeps what was read further back", () => {
    const joined = joinPages({ posts: [at(1), at(2), at(3)], older: "2026-01-01" }, { posts: [at(3), at(4)], older: "2026-01-03" });
    expect(keys(joined.posts)).toEqual(["q1", "q2", "q3", "q4"]);
    expect(joined.older).toBe("2026-01-01");
  });

  it("starts afresh when there's a gap, rather than hide it", () => {
    const joined = joinPages({ posts: [at(1), at(2)] }, { posts: [at(5), at(6)], older: "2026-01-05" });
    expect(keys(joined.posts)).toEqual(["q5", "q6"]);
    expect(joined.older).toBe("2026-01-05");
  });

  it("takes the new page whole when that's everything", () => {
    expect(keys(joinPages({ posts: [at(1)] }, { posts: [at(2)] }).posts)).toEqual(["q2"]);
  });

  it("plays what can be played, in the order it was said", () => {
    const said = (uri: string, audioUrl?: string): ChatPost => ({ key: uri, kind: "answer", at: "", note: { uri, player: "p", createdAt: "", ...(audioUrl ? { audioUrl } : {}) } });
    expect(notesIn([said("a", "x"), at(1), said("b"), said("c", "x")]).map((n) => n.uri)).toEqual(["a", "c"]);
  });
});
