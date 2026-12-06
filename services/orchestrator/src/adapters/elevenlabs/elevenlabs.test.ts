import { describe, expect, it } from "vitest";
import { ElevenLabsVoiceCloner } from "./voice-cloner.js";
import { ElevenLabsAudioRenderer } from "./audio-renderer.js";

describe("ElevenLabs Adapters", () => {
  describe("ElevenLabsVoiceCloner", () => {
    it("creates an instant voice clone via POST /v1/voices/add", async () => {
      let requestedUrl = "";
      let capturedHeaders: Record<string, string> = {};
      let capturedBody: any = null;

      const mockFetch: typeof fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
        if (url.includes("sample-audio.webm")) {
          return new Response(new Uint8Array([1, 2, 3, 4]), {
            status: 200,
            headers: { "content-type": "audio/webm" },
          });
        }
        if (url.endsWith("/v1/voices/add")) {
          requestedUrl = url;
          capturedHeaders = (init?.headers as Record<string, string>) || {};
          capturedBody = init?.body;
          return new Response(JSON.stringify({ voice_id: "el_ivc_voice_999" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response("Not found", { status: 404 });
      };

      const cloner = new ElevenLabsVoiceCloner({
        apiKey: "test_xi_api_key_123",
        fetchImpl: mockFetch,
      });

      const voiceId = await cloner.createIvc({
        characterId: "gawain",
        sampleAudioUrls: ["https://example.com/sample-audio.webm"],
      });

      expect(voiceId).toBe("el_ivc_voice_999");
      expect(requestedUrl).toBe("https://api.elevenlabs.io/v1/voices/add");
      expect(capturedHeaders["xi-api-key"]).toBe("test_xi_api_key_123");
      expect(capturedBody).not.toBeNull();
      expect(capturedBody?.get("name")).toBe("bardcast-gawain");
    });

    it("links a shared PVC via sharing URL", async () => {
      let requestedUrl = "";
      let capturedHeaders: Record<string, string> = {};

      const mockFetch: typeof fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
        if (url.includes("/v1/voices/add/user_pub_456/voice_pvc_789")) {
          requestedUrl = url;
          capturedHeaders = (init?.headers as Record<string, string>) || {};
          return new Response(JSON.stringify({ voice_id: "voice_pvc_789" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return new Response("Not found", { status: 404 });
      };

      const cloner = new ElevenLabsVoiceCloner({
        apiKey: "test_xi_api_key_123",
        fetchImpl: mockFetch,
      });

      const voiceId = await cloner.linkSharedPvc({
        sharingLink: "https://elevenlabs.io/app/voice-lab/share/user_pub_456/voice_pvc_789",
      });

      expect(voiceId).toBe("voice_pvc_789");
      expect(requestedUrl).toBe("https://api.elevenlabs.io/v1/voices/add/user_pub_456/voice_pvc_789");
      expect(capturedHeaders["xi-api-key"]).toBe("test_xi_api_key_123");
    });

    it("revokes a voice model via DELETE /v1/voices/{voice_id}", async () => {
      let deletedUrl = "";

      const mockFetch: typeof fetch = async (input) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
        if (url.includes("/v1/voices/voice_pvc_789")) {
          deletedUrl = url;
          return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
        }
        return new Response("Not found", { status: 404 });
      };

      const cloner = new ElevenLabsVoiceCloner({
        apiKey: "test_xi_api_key_123",
        fetchImpl: mockFetch,
      });

      await cloner.revoke("elevenlabs-voice:voice_pvc_789");
      expect(deletedUrl).toBe("https://api.elevenlabs.io/v1/voices/voice_pvc_789");
    });
  });

  describe("ElevenLabsAudioRenderer", () => {
    it("goes through a Cloudflare AI Gateway when one is configured", async () => {
      const calls: Array<{ url: string; headers: Record<string, string> }> = [];
      const mockFetch: typeof fetch = async (input, init) => {
        calls.push({ url: String(input), headers: init?.headers as Record<string, string> });
        return new Response(new Uint8Array([0xff, 0xfb]), { status: 200, headers: { "content-type": "audio/mpeg" } });
      };
      const renderer = new ElevenLabsAudioRenderer({
        apiKey: "xi_key",
        defaultNarratorVoiceId: "narrator_1",
        gateway: { accountId: "acct", gatewayId: "bardcast", token: "aig_token" },
        fetchImpl: mockFetch,
      });

      await renderer.renderLine({ text: "Who are you when nobody's watching?" });
      await renderer.render({ transcript: "", script: [{ speaker: "char.wren", text: "Judged." }], voices: { "char.wren": "cloned_wren" } });

      expect(calls.map((c) => c.url)).toEqual([
        "https://gateway.ai.cloudflare.com/v1/acct/bardcast/elevenlabs/v1/text-to-speech/narrator_1",
        // A player's cloned voice goes through the gateway too: same key, same account.
        "https://gateway.ai.cloudflare.com/v1/acct/bardcast/elevenlabs/v1/text-to-speech/cloned_wren",
      ]);
      expect(calls[0]!.headers["xi-api-key"]).toBe("xi_key");
      expect(calls[0]!.headers["cf-aig-authorization"]).toBe("Bearer aig_token");
    });

    it("speaks one line in the narrator voice and hands back the bytes", async () => {
      const urls: string[] = [];
      const mockFetch: typeof fetch = async (input) => {
        urls.push(String(input));
        return new Response(new Uint8Array([0xff, 0xfb, 0x90, 0x64]), { status: 200, headers: { "content-type": "audio/mpeg" } });
      };
      const renderer = new ElevenLabsAudioRenderer({ apiKey: "k", defaultNarratorVoiceId: "narrator_1", fetchImpl: mockFetch });

      const line = await renderer.renderLine({ text: "  What do people call you?  " });
      expect(urls).toEqual(["https://api.elevenlabs.io/v1/text-to-speech/narrator_1"]);
      expect(line.audio.type).toBe("audio/mpeg");
      expect(line.audio.size).toBe(4);

      await renderer.renderLine({ text: "Again.", voiceRef: "other_voice" });
      expect(urls.at(-1)).toBe("https://api.elevenlabs.io/v1/text-to-speech/other_voice");
    });

    it("renders multi-voice dialogue and stitches audio chunks into audioRef", async () => {
      const calls: Array<{ url: string; body: any; headers: any }> = [];

      const mockFetch: typeof fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
        const body = init?.body ? JSON.parse(init.body as string) : null;
        calls.push({ url, body, headers: init?.headers });

        // Return a mock audio mp3 chunk
        const chunk = new Uint8Array([0xff, 0xfb, 0x90, 0x64]); // MPEG header prefix
        return new Response(chunk, {
          status: 200,
          headers: { "content-type": "audio/mpeg" },
        });
      };

      const storedAudio: Array<{ key: string; length: number; contentType: string }> = [];
      const mockStorage = {
        async storeAudio(key: string, buffer: Uint8Array, contentType: string) {
          storedAudio.push({ key, length: buffer.length, contentType });
          return `https://r2.bardcast.dev/${key}`;
        },
      };

      const renderer = new ElevenLabsAudioRenderer({
        apiKey: "test_xi_api_key_123",
        defaultNarratorVoiceId: "narrator_voice_default",
        storage: mockStorage,
        fetchImpl: mockFetch,
      });

      const result = await renderer.render({
        transcript: "The road stretches on. Gawain speaks.",
        script: [
          { speaker: "narrator", text: "The tavern was warm." },
          { speaker: "gawain", text: "I must ride north." },
          { speaker: "narrator", text: "And he departed." },
        ],
        voices: {
          gawain: "voice_gawain_cloned",
        },
      });

      expect(calls).toHaveLength(3);
      // Line 1: narrator voice
      expect(calls[0]?.url).toBe("https://api.elevenlabs.io/v1/text-to-speech/narrator_voice_default");
      expect(calls[0]?.body.text).toBe("The tavern was warm.");
      // Line 2: gawain cloned voice
      expect(calls[1]?.url).toBe("https://api.elevenlabs.io/v1/text-to-speech/voice_gawain_cloned");
      expect(calls[1]?.body.text).toBe("I must ride north.");
      // Line 3: narrator voice
      expect(calls[2]?.url).toBe("https://api.elevenlabs.io/v1/text-to-speech/narrator_voice_default");

      // Verify stored audio
      expect(storedAudio).toHaveLength(1);
      expect(storedAudio[0]?.length).toBe(12); // 3 chunks * 4 bytes each = 12 bytes stitched
      expect(storedAudio[0]?.contentType).toBe("audio/mpeg");
      expect(result.audioRef).toMatch(/^https:\/\/r2\.bardcast\.dev\/chapters\/chapter-/);
      expect(result.durationSeconds).toBeGreaterThan(0);
    });

    it("falls back to base64 data URI when storage is not configured", async () => {
      const mockFetch: typeof fetch = async () => {
        const chunk = new Uint8Array([10, 20, 30]);
        return new Response(chunk, {
          status: 200,
          headers: { "content-type": "audio/mpeg" },
        });
      };

      const renderer = new ElevenLabsAudioRenderer({
        apiKey: "test_xi_api_key_123",
        fetchImpl: mockFetch,
      });

      const result = await renderer.render({
        transcript: "Simple narrative line.",
        voices: {},
      });

      expect(result.audioRef).toMatch(/^data:audio\/mpeg;base64,/);
    });

    it("defaults to eleven_v4, applies IPA pronunciations, bracket tags, quotes, caching, pauses, and timings", async () => {
      const calls: Array<{ url: string; body: any }> = [];
      // Valid 1-frame MPEG-1 Layer III 44100 Hz 128 kbps frame (417 bytes, ~26ms)
      const validMp3Frame = new Uint8Array(417);
      validMp3Frame[0] = 0xff;
      validMp3Frame[1] = 0xfb;
      validMp3Frame[2] = 0x90;
      validMp3Frame[3] = 0xc4;

      const mockFetch: typeof fetch = async (input, init) => {
        calls.push({ url: String(input), body: JSON.parse(init?.body as string) });
        return new Response(validMp3Frame, { status: 200, headers: { "content-type": "audio/mpeg" } });
      };

      const memCache = new Map<string, Uint8Array>();
      const cache = {
        async get(key: string) { return memCache.get(key) ?? null; },
        async set(key: string, audio: Uint8Array) { memCache.set(key, audio); },
      };

      const renderer = new ElevenLabsAudioRenderer({
        apiKey: "xi_key",
        defaultNarratorVoiceId: "v_narrator",
        fetchImpl: mockFetch,
      });

      const input = {
        transcript: "",
        script: [
          { speaker: "narrator", text: "## Meal One", spoken: false, paragraph: 0 },
          {
            speaker: "lavande-chef",
            text: "\"If you want to cook *your* food at Bistro Lavande, open *your* restaurant,\"",
            direction: "cold, clipped, contemptuous",
            paragraph: 1,
          },
          { speaker: "narrator", text: " he'd spat.", paragraph: 1 },
          { speaker: "narrator", text: "---", spoken: false, paragraph: 2 },
          { speaker: "emma", text: "\"Sure. Thanks for the advice.\"", direction: "flat and polite", paragraph: 3 },
        ],
        voices: {
          "lavande-chef": { voiceId: "v_chef", modelId: "eleven_v4", stability: 0.4, similarityBoost: 0.8 },
          emma: { voiceId: "v_emma", modelId: "eleven_v3" },
        },
        pronunciations: {
          Lavande: "/la.vɑ̃d/",
        },
        pauses: { turnMs: 100, paragraphMs: 200, sceneBreakMs: 500 },
        stripDialogueQuotes: true,
        emphasis: "upper" as const,
        cache,
      };

      // 1. Dry-run plan makes zero network calls
      const plan = await renderer.plan(input);
      expect(calls).toHaveLength(0);
      expect(plan.spokenCount).toBe(3);
      expect(plan.segments[0]?.spoken).toBe(false);
      expect(plan.segments[0]?.pauseAfterMs).toBe(0); // heading adds no silence
      expect(plan.segments[1]?.preparedText).toBe(
        "[cold, clipped, contemptuous] If you want to cook YOUR food at Bistro /la.vɑ̃d/, open YOUR restaurant,",
      );
      expect(plan.segments[1]?.pauseAfterMs).toBe(100); // same paragraph turn pause
      expect(plan.segments[3]?.pauseAfterMs).toBe(500); // scene break pause
      expect(plan.segments[4]?.preparedText).toBe("[flat and polite] Sure. Thanks for the advice.");

      // 2. First render calls ElevenLabs for all 3 spoken segments
      const first = await renderer.render(input);
      expect(calls).toHaveLength(3);
      expect(calls[0]?.body.model_id).toBe("eleven_v4");
      expect(calls[0]?.body.voice_settings).toEqual({ stability: 0.4, similarity_boost: 0.8 });
      expect(calls[1]?.body.model_id).toBe("eleven_v4");
      expect(calls[2]?.body.model_id).toBe("eleven_v3");
      expect(first.timings?.filter((t) => t.spoken)).toHaveLength(3);
      expect(first.timings?.every((t) => t.endMs > t.startMs)).toBe(true);
      expect(first.durationMs).toBeGreaterThan(500);
      expect(first.bytes?.length).toBeGreaterThan(validMp3Frame.length * 3);

      // 3. Second render hits cache for every segment — zero new API calls
      const second = await renderer.render(input);
      expect(calls).toHaveLength(3);
      expect(second.timings?.filter((t) => t.spoken).every((t) => t.cacheHit)).toBe(true);
    });
  });
});
