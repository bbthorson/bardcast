import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";

const reported: string[] = [];
vi.mock("@bardcast/app-kit", () => ({ ORCHESTRATOR: "", reportAppFailure: (_kind: string, detail: string) => reported.push(detail) }));
const { find, request, RequestError, send } = await import("./request.js");

const Song = z.object({ title: z.string(), verses: z.array(z.object({ line: z.string() })) });
const answer = (status: number, body?: unknown) => {
  const fetched = vi.fn(async (_url: string, _init: RequestInit) => new Response(body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetched);
  return fetched;
};
afterEach(() => {
  vi.unstubAllGlobals();
  reported.length = 0;
});

it("hands back what the schema describes, and ignores a field it doesn't know", async () => {
  answer(200, { title: "Ballad", verses: [], added: "since this copy was installed" });
  expect(await request("/api/songs/1", Song)).toEqual({ title: "Ballad", verses: [] });
  expect(reported).toEqual([]);
});

it("refuses an answer with part of it missing", async () => {
  answer(200, { title: "Ballad" });
  await expect(request("/api/songs/1", Song)).rejects.toThrow("can't read");
  expect(reported).toEqual(["/api/songs: verses invalid_type"]);
});

it("still shows an answer with an odd record in it, and reports where without saying what was there", async () => {
  const body = { title: "Ballad", verses: [{ line: 7 }, { line: { said: "my secret" } }] };
  answer(200, body);
  expect(await request("/api/songs/song.1/verses?by=did:plc:x", Song)).toEqual(body);
  expect(reported).toEqual(["/api/songs: verses.#.line invalid_type"]);
});

it("refuses something that isn't JSON", async () => {
  answer(200, "<!doctype html>");
  await expect(request("/api/songs", Song)).rejects.toThrow("can't read");
});

it("says what the server said, in its words when they're meant for people", async () => {
  answer(409, { error: "conflict", message: "That song is taken." });
  const err = await request("/api/songs", Song).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(RequestError);
  expect(err).toMatchObject({ message: "That song is taken.", status: 409, code: "conflict" });

  answer(500, { error: "internal_error", message: "Internal server error." });
  await expect(request("/api/songs", Song, { failed: "We couldn't load your songs." })).rejects.toThrow("We couldn't load your songs.");
});

it("says so when it can't reach the server", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  await expect(request("/api/songs", Song)).rejects.toThrow("We couldn't reach Bardcast");
});

it("finds nothing where there's nothing to see, and only there", async () => {
  for (const status of [403, 404]) {
    answer(status, { error: "not_found" });
    expect(await find("/api/songs/1", Song)).toBeNull();
  }
  answer(503);
  await expect(find("/api/songs/1", Song)).rejects.toThrow("didn't go through");
});

it("sends JSON as JSON and a form as a form, and takes an empty answer", async () => {
  let fetched = answer(204);
  await send("/api/songs", { method: "POST", json: { title: "x" }, did: "did:plc:x" });
  expect(fetched.mock.calls[0]![1]).toMatchObject({ method: "POST", body: '{"title":"x"}', headers: { "content-type": "application/json", "X-Acting-Did": "did:plc:x" } });

  fetched = answer(204);
  await send("/api/songs", { method: "POST", form: new FormData() });
  expect(fetched.mock.calls[0]![1].headers).toEqual({});
});
