import { describe, expect, it } from "vitest";
import { chapterLead, ClaudeNarrativeWriter, NarrativeRefusedError } from "./narrative-writer.js";
import { NARRATOR_RULES } from "./narrator-style.js";

interface Call {
  url: string;
  headers: Headers;
  body: Record<string, any>;
}

function message(text: string, stop_reason = "end_turn", extra: Record<string, unknown> = {}) {
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: text ? [{ type: "text", text }] : [],
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
    ...extra,
  };
}

/** A fake Messages API. */
function fakeApi(reply: (body: Record<string, any>) => ReturnType<typeof message>) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    calls.push({ url: String(input), headers: new Headers(init?.headers), body });
    return Response.json(reply(body));
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const conversation = [
  { narrator: "Who are you when nobody's watching?", player: "A dwarf who keeps watch over the orphanage." },
  { narrator: "And what do people call you?", player: "Wren Ashdown" },
];

describe("ClaudeNarrativeWriter", () => {
  it("asks for one question with structured output, the narrator's style and a server-side fallback", async () => {
    const { fetchImpl, calls } = fakeApi(() => message(JSON.stringify({ question: "  When you find them, what happens next?  " })));
    const writer = new ClaudeNarrativeWriter({ apiKey: "sk-test", fetch: fetchImpl });

    const question = await writer.writeQuestion({
      conversation,
      name: "Wren Ashdown",
      attribute: "class",
      candidates: [
        { key: "paladin", meaning: "Paladin: a holy warrior bound by a sacred oath to judge and protect" },
        { key: "ranger", meaning: "Ranger: a hunter and tracker of the wilds who finds what's lost" },
      ],
    });

    expect(question).toBe("When you find them, what happens next?");
    const { url, headers, body } = calls[0]!;
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(headers.get("authorization")).toBe("Bearer sk-test");
    expect(headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(body.model).toBe("claude-opus-5-5");
    expect(body.fallbacks).toBe("default");
    expect(body.output_config.effort).toBe("medium");
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.system[0].text).toMatch(/friend who runs the game/);
    // The player's words arrive marked as theirs, and the question is about the candidates.
    const prompt = body.messages[0].content.map((c: { text: string }) => c.text).join("\n");
    expect(prompt).toContain("<player>A dwarf who keeps watch over the orphanage.</player>");
    expect(prompt).toContain("a holy warrior bound by a sacred oath");
    expect(prompt).toContain("never a quiz");
  });

  it("writes a card, fitted to the domain's limits", async () => {
    const card = {
      concept: "A dwarf who keeps the orphanage's door, and its grudges.",
      quirks: ["Counts the children at every doorway.", "Hums hymns off-key.", "Keeps a list.", "One too many."],
      drives: ["To see every child grown."],
      quote: "A dwarf who keeps watch over the orphanage.",
    };
    const { fetchImpl } = fakeApi(() => message(JSON.stringify(card)));
    const writer = new ClaudeNarrativeWriter({ apiKey: "k", fetch: fetchImpl });

    const written = await writer.writeCard({ conversation, name: "Wren Ashdown", settled: { class: "Paladin" } });
    expect(written.quirks).toHaveLength(3);
    expect(written.quote).toBe(card.quote);
  });

  it("goes through the AI Gateway's anthropic route when one is configured", async () => {
    const { fetchImpl, calls } = fakeApi(() => message(JSON.stringify({ line: "Owes the baker a favour she won't name." })));
    const writer = new ClaudeNarrativeWriter({
      apiKey: "k",
      model: "claude-sonnet-5-5",
      gateway: { accountId: "acct", gatewayId: "bardcast", token: "aig" },
      fetch: fetchImpl,
    });

    await writer.reviseCardLine({
      conversation,
      name: "Wren Ashdown",
      settled: {},
      card: { concept: "c", quirks: ["q"], drives: ["d"], quote: "A dwarf" },
      line: { field: "quirk", index: 0 },
    });
    expect(calls[0]!.url).toBe("https://gateway.ai.cloudflare.com/v1/acct/bardcast/anthropic/v1/messages");
    expect(calls[0]!.headers.get("cf-aig-authorization")).toBe("Bearer aig");
    expect(calls[0]!.body.model).toBe("claude-sonnet-5-5");
  });

  it("throws when Claude declines even after the fallback", async () => {
    const { fetchImpl } = fakeApi(() => message("", "refusal", { stop_details: { type: "refusal", category: "cyber", explanation: null } }));
    const writer = new ClaudeNarrativeWriter({ apiKey: "k", fetch: fetchImpl });
    const err = await writer.writeCard({ conversation, name: "Wren", settled: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NarrativeRefusedError);
    expect((err as NarrativeRefusedError).category).toBe("cyber");
  });

  it("plans a chapter anchored on roundPrompts and validates character ids and DCs", async () => {
    const planPayload = {
      title: "Lanterns on the Causeway",
      storyDate: "the 4th of Frostfall",
      povCharacterId: "char.wren",
      sceneSetup: "Fog sits ankle-deep across the broken stone bridge.",
      directorIntent: "Hold the silence until the ferryman rings twice.",
      lockedMoves: [
        {
          characterId: "char.wren",
          tactic: "Test the nearest piling.",
          notice: "Fresh iron nails.",
          say: "Nobody crosses until I hear the rope creak.",
          holdBack: "She remembers the last bridge that fell.",
          physicalTell: "Taps the stone twice with her boot.",
        },
      ],
      npcs: [
        { name: "Maren", role: "ferryman", knows: "The toll doubled at dusk." },
        { name: "Extra", role: "ignored second npc" },
      ],
      checks: [
        {
          characterId: "char.wren",
          label: "spot the frayed hemp line",
          ability: "wisdom",
          dc: 14,
          decisionNode: true,
          onFailure: { hitPoints: -3, conditionsAdded: ["winded"], conditionsRemoved: [] },
        },
        {
          characterId: "char.ghost",
          label: "should be dropped",
          ability: "strength",
          dc: 12,
        },
      ],
      beats: [
        { characterId: "char.wren", state: "Wren distrusts the bridge.", storyDate: "the 4th of Frostfall" },
      ],
    };

    const { fetchImpl, calls } = fakeApi(() => message(JSON.stringify(planPayload)));
    const writer = new ClaudeNarrativeWriter({ apiKey: "k", fetch: fetchImpl });

    const plan = await writer.planChapter({
      campaign: { title: "Greybridge", dm: "did:plc:dm", party: [], premise: "A flooded valley.", createdAt: "2026-01-01T00:00:00Z" },
      characters: [
        {
          id: "char.wren",
          profile: { displayName: "Wren Ashdown", drives: ["Keep the orphans fed"], createdAt: "2026-01-01T00:00:00Z" },
          seat: null,
          behavior: { modelRef: null, exemplars: ["I check the hinges first."], sourceReplies: [], updatedAt: "2026-01-01T00:00:00Z" },
        },
      ],
      priorChapters: [],
      roundPrompts: [
        {
          title: "What do you do at the edge of the water?",
          intent: "story",
          replies: [
            { characterId: "char.wren", characterName: "Wren Ashdown", transcript: "I test the rope before anyone steps on." },
          ],
        },
        {
          title: "On the path",
          intent: "story",
          path: { askedOf: "Bram", dmSaid: "You pass a burned mill." },
          replies: [{ characterId: "char.wren", characterName: "Wren Ashdown", transcript: "Why did you leave home?" }],
        },
      ],
      directorNote: "End on a knocking sound under the planks.",
    });

    expect(plan.title).toBe("Lanterns on the Causeway");
    expect(plan.povCharacterId).toBe("char.wren");
    expect(plan.npcs).toHaveLength(1);
    expect(plan.checks).toHaveLength(1);
    expect(plan.checks?.[0]?.onFailure?.[0]).toMatchObject({ target: "at://char.wren", hitPoints: -3 });

    const promptText = calls[0]!.body.messages[0].content.map((c: { text: string }) => c.text).join("\n");
    expect(promptText).toContain("<player>I test the rope before anyone steps on.</player>");
    // What they say to each other isn't told as an answer to the DM.
    expect(promptText).toContain("talking to each other on the road, starting with something said to Bram:\n  The DM: <player>You pass a burned mill.</player>\n  Wren Ashdown (char.wren): <player>Why did you leave home?</player>");
    expect(promptText).not.toContain("DM Prompt [story]: On the path");
    expect(promptText).toContain("End on a knocking sound under the planks.");
    expect(promptText).toContain("Use char.wren: it goes round the party.");
  });

  it("runs Pinakes 2.6.0 end-to-end for Chapter 1 (0 prior) and Chapter 2 (prior prose), scores reactive NPC via DecisionModel, and normalizes speakers & music cues", async () => {
    const decisionCalls: Array<{ state: unknown; questions: Record<string, unknown> }> = [];
    const decisions = {
      async decide(input: any): Promise<any> {
        decisionCalls.push(input);
        const out: Record<string, any> = {};
        for (const [id, q] of Object.entries<any>(input.questions)) {
          if (q.type === "noul") out[id] = { type: "noul", noul: 0.1 };
          else if (q.type === "score") {
            const probs = Object.fromEntries(q.criteria.map((_: string, i: number) => [String(i), i === 0 ? 1 : 0]));
            out[id] = { type: "score", score: 0, confidence: 1, probabilities: probs };
          } else {
            const keys = Object.keys(q.criteria);
            const probs = Object.fromEntries(keys.map((k, i) => [k, i === 0 ? 1 : 0]));
            out[id] = { type: "choice", choice: keys[0]!, confidence: 1, probabilities: probs };
          }
        }
        return out;
      },
    };

    const npcMoves = {
      moves: [
        { id: "A", tactic: "Press for the toll.", notice: "Her wet boots.", say: "Two silver, or wait until dawn.", holdBack: "The barge leaks.", physicalTell: "Spits into the river." },
        { id: "B", tactic: "Warn softly.", notice: "The fog.", say: "Go back.", holdBack: "Saw a lantern downstream.", physicalTell: "Rubs his thumb." },
        { id: "C", tactic: "Deflect.", notice: "The rope.", say: "Fog plays tricks.", holdBack: "He cut it.", physicalTell: "Glances at the post." },
      ],
    };
    const draftedScript = {
      title: "The Iron Ring",
      lines: [
        { speaker: "narrator", text: "Fog drags its sleeves over the planks." },
        { speaker: "Wren Ashdown", text: "Nobody crosses until I hear the rope creak.", direction: "quietly" },
        { speaker: "Maren", text: "Two silver, or wait until dawn.", direction: "dryly" },
        { speaker: "narrator", text: "[music: travel]" },
      ],
    };

    const { fetchImpl, calls } = fakeApi((body) => {
      const schemaProps = body.output_config?.format?.schema?.properties ?? {};
      if ("moves" in schemaProps) {
        return message(JSON.stringify(npcMoves));
      }
      return message(JSON.stringify(draftedScript));
    });

    const writer = new ClaudeNarrativeWriter({ apiKey: "k", decisions, fetch: fetchImpl });
    const baseInput = {
      campaign: { title: "Greybridge", dm: "did:plc:dm", party: [], createdAt: "2026-01-01T00:00:00Z" },
      characters: [
        {
          id: "char.wren",
          profile: { displayName: "Wren Ashdown", drives: ["Protect the weak"], createdAt: "2026-01-01T00:00:00Z" },
          seat: null,
          behavior: null,
        },
      ],
      plan: {
        title: "Fallback Title",
        storyDate: "the 4th of Frostfall",
        povCharacterId: "char.wren",
        sceneSetup: "Fog over Greybridge.",
        directorIntent: "Hold the tension.",
        lockedMoves: [
          {
            characterId: "char.wren",
            tactic: "Test the rope.",
            notice: "Fresh nails.",
            say: "Nobody crosses until I hear the rope creak.",
            holdBack: "Remembers the last bridge.",
            physicalTell: "Taps the rail.",
          },
        ],
        npcs: [{ name: "Maren", role: "ferryman", knows: "The barge leaks." }],
        beats: [{ characterId: "char.wren", state: "Wren stood firm.", storyDate: "the 4th of Frostfall" }],
      },
      resolvedChecks: [
        {
          check: { characterId: "char.wren", label: "read the hemp line", ability: "wisdom" as const, dc: 12 },
          roll: { label: "char.wren: read the hemp line", ability: "wisdom", dc: 12, mode: "normal" as const, d20s: [14], d20: 14, modifier: 2, total: 16, outcome: "success" as const, seed: 42 },
        },
      ],
    };

    // Chapter 1 (0 prior chapters)
    const ch1 = await writer.writeChapter({ ...baseInput, priorChapters: [] });
    expect(ch1.title).toBe("The Iron Ring");
    expect(decisionCalls.length).toBeGreaterThanOrEqual(1);
    expect(ch1.script).toEqual([
      { speaker: "narrator", text: "Fog drags its sleeves over the planks." },
      { speaker: "char.wren", text: "Nobody crosses until I hear the rope creak.", direction: "quietly" },
      { speaker: "narrator", text: "Two silver, or wait until dawn.", direction: "as Maren, dryly" },
      { speaker: "narrator", text: "[music: travel]", spoken: false, musicCue: "travel", pauseAfterMs: 2500 },
    ]);
    // Verify the resolved dice outcome was passed into the drafter handoff.
    const drafterPrompt1 = String(calls[1]!.body.messages[0].content);
    expect(drafterPrompt1).toContain("read the hemp line");
    expect(drafterPrompt1).toContain("success");
    // The script's guide has the narrator's own rules, and settles what Pinakes' point of view means here.
    expect(drafterPrompt1).toContain(NARRATOR_RULES);
    expect(drafterPrompt1).toContain("whose thoughts you may tell, not about grammar");
    // Verify the reactive NPC received Wren's observable move (`after:`) but NOT Wren's holdBack.
    const npcPrompt1 = String(calls[0]!.body.messages[0].content);
    expect(npcPrompt1).toContain("Nobody crosses until I hear the rope creak.");
    expect(npcPrompt1).not.toContain("Remembers the last bridge.");

    // Chapter 2 (1 prior chapter)
    const ch2 = await writer.writeChapter({
      ...baseInput,
      priorChapters: ["**Narrator:** The valley held its breath through the night."],
    });
    expect(ch2.script).toHaveLength(4);
    const drafterPrompt2 = String(calls[3]!.body.messages[0].content);
    expect(drafterPrompt2).toContain("The valley held its breath through the night.");
  });

  it("throws NarrativeRefusedError when Pinakes script drafting is refused", async () => {
    const { fetchImpl } = fakeApi(() =>
      message("", "refusal", { stop_details: { type: "refusal", category: "safety", explanation: null } }),
    );
    const writer = new ClaudeNarrativeWriter({ apiKey: "k", fetch: fetchImpl });
    await expect(
      writer.writeChapter({
        campaign: { title: "Greybridge", dm: "did:plc:dm", party: [], createdAt: "2026-01-01T00:00:00Z" },
        characters: [
          {
            id: "char.wren",
            profile: { displayName: "Wren", drives: [], createdAt: "2026-01-01T00:00:00Z" },
            seat: null,
            behavior: null,
          },
        ],
        priorChapters: [],
        plan: {
          title: "Refused",
          povCharacterId: "char.wren",
          sceneSetup: "Darkness.",
          directorIntent: "End.",
          lockedMoves: [
            { characterId: "char.wren", tactic: "Wait.", notice: "", say: "Hello.", holdBack: "", physicalTell: "" },
          ],
          npcs: [],
          beats: [],
        },
      }),
    ).rejects.toBeInstanceOf(NarrativeRefusedError);
  });

  it("suggests story-momentum prompts and normalizes unknown characterIds", async () => {
    const { fetchImpl, calls } = fakeApi(() =>
      message(
        JSON.stringify({
          suggestions: [
            {
              title: "Who taught you to distrust ferrymen?",
              scene: "The lantern swings over the black water.",
              characterId: "char.wren",
              intent: "story",
              rationale: "Pulls Wren's hesitation from Chapter 1 forward.",
              spot: "bar",
            },
            {
              title: "What will you promise the village tonight?",
              scene: "The bell stops swinging.",
              characterId: "char.unknown",
              intent: "behavior",
              rationale: "Tests group resolve.",
              spot: "the moon",
            },
          ],
        }),
      ),
    );
    const writer = new ClaudeNarrativeWriter({ apiKey: "k", fetch: fetchImpl });
    const ideas = await writer.suggestPrompts({
      campaign: { title: "Greybridge", dm: "did:plc:dm", party: [], createdAt: "2026-01-01T00:00:00Z" },
      characters: [
        {
          id: "char.wren",
          profile: { displayName: "Wren", drives: [], createdAt: "2026-01-01T00:00:00Z" },
          seat: null,
          behavior: null,
        },
      ],
      priorChapters: [{ index: 1, title: "The Iron Ring", transcript: "Rain fell." }],
      recentPrompts: [],
      count: 2,
    });
    expect(ideas).toHaveLength(2);
    expect(ideas[0]?.characterId).toBe("char.wren");
    expect(ideas[1]?.characterId).toBe("");
    // No place was given, so a spot means nothing.
    expect(ideas.some((i) => i.spot)).toBe(false);

    const placed = await writer.suggestPrompts({
      campaign: { title: "Greybridge", dm: "did:plc:dm", party: [], createdAt: "2026-01-01T00:00:00Z" },
      characters: [{ id: "char.wren", profile: { displayName: "Wren", drives: [], createdAt: "2026-01-01T00:00:00Z" }, seat: null, behavior: null }],
      priorChapters: [],
      recentPrompts: [],
      place: { name: "The Lantern", about: "A tavern.", aim: "Make them nervous.", spots: [{ id: "bar", about: "the innkeeper" }] },
      spotlight: [{ characterId: "char.wren", learn: "behavior" }],
    });
    expect(placed.map((i) => i.spot)).toEqual(["bar", undefined]);
    const asked = JSON.stringify(calls.at(-1));
    expect(asked).toContain("Make them nervous.");
    expect(asked).toContain("- bar: the innkeeper");
    expect(asked).toContain("char.wren (we'd like to see them make a hard choice)");
  });
});

describe("whose thoughts a chapter tells", () => {
  const party = [{ id: "char.wren" }, { id: "char.bram" }, { id: "char.cara" }];
  const answers = (...ids: string[]) => [
    { title: "What do you do?", intent: "story" as const, replies: ids.map((id) => ({ characterId: id, characterName: id, transcript: "I wait." })) },
  ];

  it("goes round the party, a chapter each", () => {
    expect([0, 1, 2, 3].map((told) => chapterLead(party, undefined, told))).toEqual(["char.wren", "char.bram", "char.cara", "char.wren"]);
  });

  it("passes over anyone who didn't answer this round", () => {
    expect(chapterLead(party, answers("char.wren", "char.cara"), 1)).toBe("char.cara");
    expect(chapterLead(party, answers("char.wren"), 2)).toBe("char.wren");
    expect(chapterLead(party, answers(), 1)).toBe("char.bram");
  });
});
