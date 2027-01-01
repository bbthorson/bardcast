import { campaignPath, campaignSpace, questionKey, type Prompt } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { whisperAtAntiphony } from "./antiphony-spaces.js";
import { openCampaignSpace } from "./campaign-space.js";
import { askInAccount } from "./private-questions.js";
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
 * Step 1 of the loop: the DM publishes a prompt. We save the question in
 * the DM's own account, or if that can't be, at Antiphony (private-questions.ts
 * says in which space). Then we persist the Bardcast Prompt with the link, then hand it to
 * the engagement channel for delivery to the players.
 */
export async function publishPrompt(svc: CoreServices, input: PublishPromptInput): Promise<Prompt> {
  const audience = input.audience.map((id) => `at://${id}` as const);
  const heardBy = input.heardBy ?? "dm";
  const [found, party] = await Promise.all([svc.store.getCampaign(input.campaignId), partyOf(svc, input.campaignId)]);
  const asked = party.filter((m) => asks({ audience }, m));
  // What only the DM hears never goes in the campaign's space (private-questions.ts).
  const whisperTo = heardBy === "party" ? undefined : audience.length === 1 && asked.length === 1 ? asked[0]!.player : input.dmDid;

  // If their DM couldn't have the campaign's space before, they may since.
  if (found && !found.space) await openCampaignSpace(svc, input.campaignId);
  const campaign = found?.space ? found : await svc.store.getCampaign(input.campaignId);

  const words = { title: input.title, ...(input.scene !== undefined ? { scene: input.scene } : {}) };
  const kept = campaign && (await askInAccount(svc, { campaignId: input.campaignId, campaign, ...words, heardBy, toAll: audience.length === 0, asked }));
  const vp = kept ?? (await svc.antiphony.createPrompt({
    ...words,
    actingDid: input.dmDid,
    space: whisperTo ? await whisperAtAntiphony(svc, input.campaignId, whisperTo) : campaignSpace(input.campaignId),
    // The DM's prompt is the DM's own record at the table.
    spaceAuthor: "actor",
  }));

  const prompt: Prompt = {
    campaign: `at://${input.campaignId}`,
    ...words,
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
