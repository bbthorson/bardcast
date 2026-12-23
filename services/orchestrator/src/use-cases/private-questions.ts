import { campaignSpace, whisperSpace, type Prompt, type SpaceKey, type Whisper } from "@bardcast/domain";
import type { AntiphonyReply } from "../ports/antiphony-gateway.js";
import type { CoreServices } from "../ports/index.js";
import type { PartyMember } from "./seats.js";

/**
 * Where a question and its answers live. A recording has to be in the same
 * space as the prompt it replies to, and nobody may be able to read a space
 * that holds something they weren't told:
 *
 *  - the party hears the answers: the campaign's space;
 *  - the DM asks one player alone: that player's whisper space (`whisperTo`);
 *  - the DM asks several and hears alone: the question is kept in the DM's own
 *    whisper space, and each player answers a copy of it in theirs, made when
 *    they first answer. Everyone still knows it by the one `antiphonyPromptUri`.
 */

/** Asked of several, or of whoever joins: each answers their own copy. */
const isCopied = (prompt: Prompt, dm: string) => prompt.whisperTo === dm;

/** The prompt this player's answer replies to, and its space. Null if the question isn't theirs to answer. */
export async function whereToAnswer(
  svc: CoreServices,
  input: { campaignId: string; dm: string; prompt: Prompt; did: `did:${string}` },
): Promise<{ uri: string; cid: string; space: SpaceKey } | null> {
  const { campaignId, dm, prompt, did } = input;
  const { antiphonyPromptUri: uri, antiphonyPromptCid: cid, whisperTo } = prompt;
  if (!uri || !cid) return null;
  if (!whisperTo) return { uri, cid, space: campaignSpace(campaignId) };
  const space = whisperSpace(campaignId, did);
  if (whisperTo === did) return { uri, cid, space };
  if (!isCopied(prompt, dm)) return null;

  const copy = (await svc.store.listQuestionCopies(uri)).get(did) ?? (await makeCopy(svc, { dm: dm as `did:${string}`, prompt, did, uri, space }));
  return { uri: copy.promptUri, cid: copy.promptCid, space };
}

async function makeCopy(svc: CoreServices, input: { dm: `did:${string}`; prompt: Prompt; did: string; uri: string; space: SpaceKey }): Promise<Whisper> {
  const { dm, prompt, did, uri, space } = input;
  const made = await svc.antiphony.createPrompt({
    title: prompt.title,
    ...(prompt.scene !== undefined ? { scene: prompt.scene } : {}),
    // Still the DM's question, and their own record.
    actingDid: dm,
    space,
    spaceAuthor: "actor",
  });
  // Two answers sent at once would each make one: the store keeps one, and both use it.
  return svc.store.claimQuestionCopy(uri, did, { promptUri: made.uri, promptCid: made.cid, createdAt: svc.clock().toISOString() });
}

/** What these players recorded in answer to a question, wherever it's kept. */
export async function repliesFrom(svc: CoreServices, prompt: Prompt, dm: string, members: Array<Pick<PartyMember, "player">>): Promise<AntiphonyReply[]> {
  const uri = prompt.antiphonyPromptUri;
  if (!uri || members.length === 0) return [];
  const by = (r: AntiphonyReply) => r.authorDid ?? r.author;
  if (!isCopied(prompt, dm)) {
    const players = new Set<string>(members.map((m) => m.player));
    return (await svc.antiphony.listReplies(uri)).filter((r) => players.has(by(r)));
  }
  const copies = await svc.store.listQuestionCopies(uri);
  const answers = await Promise.all(
    members.map(async ({ player }) => {
      // A DM who plays too answers the original: it's in their own space already.
      const at = player === dm ? uri : copies.get(player)?.promptUri;
      return at ? (await svc.antiphony.listReplies(at)).filter((r) => by(r) === player) : [];
    }),
  );
  return answers.flat();
}
