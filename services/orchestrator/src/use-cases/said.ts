import type { Campaign, Prompt } from "@bardcast/domain";
import type { CoreServices } from "../ports/index.js";
import { reportFailure } from "./failures.js";
import { needsSignIn } from "./own-space.js";
import { heldByAntiphony } from "./private-questions.js";

/** Questions looked up, or recordings deleted from an account, at once. */
const AT_ONCE = 10;

interface Said {
  /** In their own accounts, with a copy at Antiphony. */
  inAccount: string[];
  /** Only at Antiphony: there's no other. */
  onlyHere: string[];
  /** Some couldn't be looked up just now, so there may be more. */
  unsure: boolean;
}

/** Everything these people have recorded in a campaign, deleted or not, and where it's kept. */
export async function saidBy(svc: CoreServices, input: { campaignId: string; campaign: Campaign; dids: string[] }): Promise<Said> {
  const { campaignId, campaign, dids } = input;
  const theirs = new Set(dids);
  const [kept, talk, prompts, lines] = await Promise.all([
    Promise.all(dids.map((did) => svc.store.listKeptBy(campaignId, did))),
    svc.store.listTalk(campaignId),
    svc.store.listPrompts(campaignId),
    Promise.all(dids.map((did) => svc.store.getWhisper(campaignId, did))),
  ]);
  const onlyHere = new Set(talk.filter((t) => theirs.has(t.player) && !t.kept && !t.gone).map((t) => t.uri));
  let unsure = false;
  const look = async (ref: string, find: () => Promise<Array<{ uri: string; author: string; authorDid?: string }>>) => {
    try {
      for (const r of await find()) if (theirs.has(r.authorDid ?? r.author)) onlyHere.add(r.uri);
    } catch (err) {
      unsure = true;
      await reportFailure(svc, "recording", ref, err);
    }
  };
  await Promise.all(lines.map((line) => line && look(line.promptUri, () => svc.antiphony.listReplies(line.promptUri))));
  const asked = prompts.filter((p): p is Prompt & { antiphonyPromptUri: string } => Boolean(p.antiphonyPromptUri));
  for (let i = 0; i < asked.length; i += AT_ONCE) {
    await Promise.all(asked.slice(i, i + AT_ONCE).map((prompt) => look(prompt.antiphonyPromptUri, () => heldByAntiphony(svc, { campaignId, prompt, dm: campaign.dm }, dids))));
  }
  return { inAccount: kept.flat().map((k) => k.uri), onlyHere: [...onlyHere], unsure };
}

/** Their account can't be reached until they sign in again. The message is for them. */
export class AccountError extends Error {}

/** Delete what they saved from their own account. Only ever because they asked. Trying again carries on. */
export async function deleteFromAccount(svc: CoreServices, did: string, uris: string[], otherwise = ""): Promise<void> {
  if (uris.length === 0) return;
  const account = svc.ownSpace?.account;
  if (!account) throw new Error("no way to reach people's own accounts here");
  try {
    for (let i = 0; i < uris.length; i += AT_ONCE) await Promise.all(uris.slice(i, i + AT_ONCE).map((uri) => account.remove({ did, uri })));
  } catch (err) {
    if (needsSignIn(err)) throw new AccountError(`These are in your own account. Sign out and in again so we can delete them, then try once more. ${otherwise}`.trim());
    throw err;
  }
}
