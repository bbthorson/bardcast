import { campaignPath, campaignSpace, questionKey, whisperSpace, type Prompt } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { asks } from "./prompt-answers.js";
import { partyOf } from "./seats.js";
import { reportFailure } from "./failures.js";

export interface PublishPromptInput {
  promptId: string;
  campaignId: string;
  title: string;
  scene?: string;
  /** The DM authoring the prompt — the post is tied to this DID in Antiphony. */
  dmDid: `did:${string}`;
  /** Character ids the prompt targets. */
  audience: string[];
  intent?: Prompt["intent"];
  /** Who may hear the answers. Only the DM, unless they say otherwise. */
  heardBy?: Prompt["heardBy"];
  /** Don't alert anyone: the caller tells players once about several questions. */
  quiet?: boolean;
}

/**
 * Step 1 of the loop: the DM publishes a prompt. We create the backing audio
 * prompt in Antiphony, in the campaign's private space (so the players' replies
 * land there too) or, when the DM asks one player alone, in the whisper space
 * only the two of them can read. Then we persist the Bardcast Prompt with the link, then hand it to
 * the engagement channel for delivery to the players.
 */
export async function publishPrompt(svc: CoreServices, input: PublishPromptInput): Promise<Prompt> {
  const audience = input.audience.map((id) => `at://${id}` as const);
  const heardBy = input.heardBy ?? "dm";
  const [campaign, party] = await Promise.all([svc.store.getCampaign(input.campaignId), partyOf(svc, input.campaignId)]);
  const asked = party.filter((m) => asks({ audience }, m));
  // TODO(bardcast): a question the DM asks several players privately still sits in the
  // campaign's space, because a reply must live where its question does. It needs a
  // prompt per player before a PDS hosts campaign spaces (use-cases/space-access.ts).
  const whisperTo = heardBy === "dm" && audience.length === 1 && asked.length === 1 ? asked[0]!.player : undefined;

  const vp = await svc.antiphony.createPrompt({
    title: input.title,
    ...(input.scene !== undefined ? { scene: input.scene } : {}),
    actingDid: input.dmDid,
    space: whisperTo ? whisperSpace(input.campaignId, whisperTo) : campaignSpace(input.campaignId),
    // The DM's prompt is the DM's own record at the table.
    spaceAuthor: "actor",
  });

  const prompt: Prompt = {
    campaign: `at://${input.campaignId}`,
    title: input.title,
    ...(input.scene !== undefined ? { scene: input.scene } : {}),
    audience,
    intent: input.intent ?? "story",
    heardBy,
    ...(whisperTo ? { whisperTo } : {}),
    antiphonyPromptUri: vp.uri,
    // Kept with the uri: a reply must name the prompt's real CID.
    antiphonyPromptCid: vp.cid,
    createdAt: svc.clock().toISOString(),
  };
  await svc.store.putPrompt(input.promptId, prompt);

  if (input.quiet) return prompt;

  // The question is asked and waiting in Bardcast whether or not anyone's phone rings.
  try {
    await svc.engagement.notify({
      about: "question",
      ref: input.promptId,
      campaignTitle: campaign?.title ?? "Your campaign",
      // Only the DM hears the answers, so the question itself is kept off lock screens too.
      ...(heardBy === "party" ? { title: input.title } : {}),
      url: campaignPath(input.campaignId, { question: questionKey(prompt) }),
      audience: asked.map((m) => m.player).filter((did) => did !== input.dmDid),
    });
  } catch (err) {
    await reportFailure(svc, "alerts", input.promptId, err);
  }

  return prompt;
}
