import { TID } from "@atproto/common-web";
import {
  ABILITY_SCORES,
  type AbilityScore,
  type AbilityScores,
  applyBackgroundIncreases,
  attributeOptions,
  attributeQuestion,
  type BackgroundIncreases,
  type CardLine,
  CharacterCard,
  type CharacterProfile,
  type CharacterSheet,
  chooseQuestion,
  Collections,
  Creation,
  CREATION_ATTRIBUTES,
  type CreationAttribute,
  type CreationQuestion,
  type CreationStep,
  type CreationTurn,
  type CreationView,
  inSpaceOf,
  isPersonality,
  isPlayerQuote,
  isStandardArray,
  NAME_QUESTION,
  nextStep,
  OPENERS,
  type OpenerId,
  openOptions,
  optionLabel,
  parseSpaceRecordUri,
  placeStandardArray,
  playerQuoteFrom,
  spaceOfPost,
  playerWords,
  settles,
  type SrdClass,
  startingFeatures,
  startingKitFor,
  type StrongRef,
  suggestRest,
  UNCLEAR_TRAIT_VALUE,
  unsettledAttributes,
} from "@bardcast/domain";
import { AntiphonyError } from "../ports/antiphony-gateway.js";
import { getClass } from "@bardcast/srd";
import type { CoreServices } from "../ports/index.js";
import type { ChoiceQuestion, ScoreQuestion } from "../ports/decision-model.js";
import type { CreationConversation } from "../ports/narrative-writer.js";
import { creationSpace } from "./antiphony-spaces.js";
import { agreeToPublish } from "./publish-character.js";
import { writeSheetVersion } from "./sheets.js";
import { reportFailure } from "./failures.js";
import { changed } from "./watching.js";
import { keepInAccount, needsSignIn, readFromAccount, removeFromAccount } from "./own-space.js";

/**
 * Session zero (docs/character-creation.md, "Session zero, out loud"). The
 * narrator asks one voice prompt at a time in the player's own space; after
 * each answer Clef reads the whole conversation, and code in
 * @bardcast/domain's creation.ts decides what's settled and what to ask next.
 * The NarrativeWriter only phrases questions and writes the card.
 *
 * The creation is saved after every step, so a player can answer over days,
 * and a failure partway (the writer, the voice render, Antiphony) loses
 * nothing: `advanceCreation` picks up from the saved state.
 */

export class CreationError extends Error {
  constructor(
    message: string,
    readonly code: "not_found" | "forbidden" | "conflict" | "invalid",
  ) {
    super(message);
    this.name = "CreationError";
  }
}

type PlayerDid = `did:${string}`;

function view(id: string, creation: Creation): CreationView {
  const next = nextStep(creation);
  // They've since said something that makes it the wrong thing to ask.
  const stale = creation.asking && !sameStep(creation.asking, next);
  return { id, creation: stale ? withoutAsking(creation) : creation, next };
}

async function load(svc: CoreServices, id: string, did: string): Promise<Creation> {
  const creation = await svc.store.getCreation(id);
  if (!creation) throw new CreationError(`no creation ${id}`, "not_found");
  if (creation.player !== did) throw new CreationError("that creation belongs to another player", "forbidden");
  return creation;
}

async function save(svc: CoreServices, id: string, creation: Creation): Promise<Creation> {
  const valid = Creation.parse({ ...creation, updatedAt: svc.clock().toISOString() });
  await svc.store.putCreation(id, valid);
  await changed(svc, id);
  return valid;
}

function conversation(creation: Creation): CreationConversation {
  return creation.turns.map((t) => ({
    narrator: t.question,
    ...(t.reply?.transcript ? { player: t.reply.transcript } : {}),
  }));
}

/** Start a character: the first prompt goes into the player's space (made now, if this is their first). */
export async function startCreation(svc: CoreServices, input: { did: PlayerDid; /** What to ask first. */ opener?: OpenerId | undefined }): Promise<CreationView> {
  const now = svc.clock().toISOString();
  const id = `creation.${TID.nextStr()}`;
  await svc.antiphony.ensureSpace(await creationSpace(svc, input.did));
  let creation: Creation = {
    player: input.did,
    status: "talking",
    turns: [],
    settled: {},
    name: {},
    createdAt: now,
    updatedAt: now,
  };
  const turn = await speak(svc, creation, { kind: "opener", question: OPENERS[input.opener ?? "nobody"] });
  creation = await save(svc, id, { ...creation, turns: [turn] });
  return view(id, creation);
}

export async function getCreation(svc: CoreServices, input: { id: string; did: string }): Promise<CreationView> {
  return view(input.id, await load(svc, input.id, input.did));
}

export async function listCreations(svc: CoreServices, input: { did: string }): Promise<CreationView[]> {
  return (await svc.store.listCreations(input.did)).map(({ id, creation }) => view(id, creation));
}

/**
 * The player throws away a character they haven't finished. Only the unfinished
 * one goes: a saved character is theirs, with records behind it. Recordings
 * kept in their own account go too; ones Antiphony keeps stay in Bardcast's
 * space for them, and nothing uses them again.
 */
export async function discardCreation(svc: CoreServices, input: { id: string; did: string }): Promise<void> {
  const creation = await load(svc, input.id, input.did);
  if (creation.status === "confirmed") throw new CreationError("this character is already saved", "conflict");
  try {
    await removeFromAccount(svc, input.did, creation.turns.flatMap((t) => t.reply?.uri ?? []));
  } catch (err) {
    // Kept, so they can try again: once it's gone, so is the only list of what to delete.
    if (needsSignIn(err)) {
      throw new CreationError("Your recordings are in your own account. Sign out and in again so we can delete them, then try once more.", "conflict");
    }
    throw err;
  }
  await svc.store.deleteCreation(input.id);
}

/**
 * A fresh link to hear the narrator ask one of the creation's questions. Used
 * by the player's screen at once, never stored (it expires within the hour).
 */
export async function questionAudio(
  svc: CoreServices,
  input: { id: string; did: string; turn: number },
): Promise<string | undefined> {
  const creation = await load(svc, input.id, input.did);
  const turn = creation.turns[input.turn];
  if (!turn) throw new CreationError(`no question ${input.turn}`, "not_found");
  return svc.antiphony.playbackUrl(turn.prompt.uri);
}

export interface AnswerCreationInput {
  id: string;
  did: PlayerDid;
  /** The spoken answer. Posted as a reply to the current prompt, in the player's space. */
  audio?: Blob;
  /** A typed answer (the text fallback), or the client's own transcript of the audio. */
  text?: string;
}

/**
 * The player answers the current prompt. The answer is saved before anything
 * reads it, then the conversation moves on as far as it can.
 */
export async function answerCreation(svc: CoreServices, input: AnswerCreationInput): Promise<CreationView> {
  let creation = await load(svc, input.id, input.did);
  if (creation.asking) {
    // They read it and answered before it had a voice. It'll be a turn in a moment.
    await advanceCreation(svc, input);
    creation = await load(svc, input.id, input.did);
  }
  if (creation.status !== "talking") throw new CreationError("the conversation is over", "conflict");
  const last = creation.turns.at(-1);
  // A recording nobody has the words of yet can be answered over, so a failed or
  // slow transcript never leaves the player stuck.
  if (!last || last.reply?.transcript) throw new CreationError("there's no question waiting for an answer", "conflict");
  const text = input.text?.trim() || undefined;
  if (!input.audio && !text) throw new CreationError("an answer needs audio or text", "invalid");

  let uri: string | undefined;
  if (input.audio) {
    uri = await keepInAccount(svc, { did: input.did, audio: input.audio, title: last.question, ...(text ? { text } : {}) });
    uri ??= await svc.antiphony.createReply({
      promptUri: last.prompt.uri,
      promptCid: last.prompt.cid,
      space: spaceOfPost(last.prompt.uri),
      audioBlob: input.audio,
      actingDid: input.did,
      // The player's answer is their own recording.
      spaceAuthor: "actor",
      ...(text ? { text } : {}),
    });
  }
  // A spoken answer's words come later: advanceCreation fetches them.
  const reply: NonNullable<CreationTurn["reply"]> = {
    ...(uri ? { uri } : {}),
    ...(text ? { transcript: text } : {}),
    at: svc.clock().toISOString(),
  };
  await save(svc, input.id, replaceLast(creation, { ...last, reply }));
  if (last.reply?.uri) {
    // The one they've answered over: nothing points at it any more.
    await removeFromAccount(svc, input.did, [last.reply.uri]).catch((err: unknown) => reportFailure(svc, "recording", input.id, err));
  }
  return advanceCreation(svc, input);
}

/** The player is sitting there waiting for it. */
const TRANSCRIPT_LATE_MS = 60 * 1000;

/**
 * Move the conversation on as far as it can go without the player: fetch a
 * pending transcript, have Clef read the latest answer, and ask the next
 * question. Safe to call any time; with nothing to do it does nothing. Each
 * step is saved as it's done, so whoever's watching sees it happen. Antiphony's
 * news and the app checking back both call it, so it's done one at a time.
 */
export async function advanceCreation(svc: CoreServices, input: { id: string; did: string }): Promise<CreationView> {
  const advance = async () => {
    await hearAnswer(svc, input);
    return view(input.id, await askNext(svc, input));
  };
  return svc.live ? svc.live.inTurn(input.id, advance) : advance();
}

/** Antiphony has finished with a recording. If it's the answer a creation is waiting for, carry on with it. */
export async function replyHeard(svc: CoreServices, replyUri: string): Promise<void> {
  // A player's recording has them as its author, whichever space it's in.
  const did = parseSpaceRecordUri(replyUri)?.author;
  if (!did) return;
  const found = (await svc.store.listCreations(did)).find(({ creation }) => creation.status === "talking" && creation.turns.at(-1)?.reply?.uri === replyUri);
  if (!found) return;
  try {
    await advanceCreation(svc, { id: found.id, did });
  } catch (err) {
    // They threw it away meanwhile.
    if (!(err instanceof CreationError)) throw err;
  }
}

/** Get the words of the latest answer, if they've come, and have Clef read them. */
async function hearAnswer(svc: CoreServices, input: { id: string; did: string }): Promise<void> {
  let creation = await load(svc, input.id, input.did);
  if (creation.status !== "talking") return;
  const last = creation.turns.at(-1);
  if (last?.reply && !last.reply.transcript && last.reply.uri) {
    if (last.reply.unheard) return; // Theirs to answer again.
    const heard = await hearReply(svc, last.prompt.uri, last.reply.uri, creation.player as PlayerDid);
    if (heard === "pending") {
      if (svc.clock().getTime() - Date.parse(last.reply.at) > TRANSCRIPT_LATE_MS) {
        await reportFailure(svc, "transcript", last.reply.uri, new Error("Still no transcript."));
      }
      return;
    }
    const reply = { ...last.reply, ...(heard === "unheard" ? { unheard: true } : { transcript: heard.transcript }) };
    creation = await save(svc, input.id, replaceLast(creation, { ...last, reply }));
    if (heard === "unheard") return;
  }

  const answered = creation.turns.at(-1);
  if (answered?.reply?.transcript && !answered.reading) await save(svc, input.id, await read(svc, creation));
}

/** How often what to ask can change while it's being asked, before leaving it for the next check. */
const ASK_TRIES = 3;

/**
 * Ask whatever comes next. Writing and voicing it take a while, and the player
 * can settle things meanwhile ("that's not me"), so each result goes onto the
 * creation as it is by then, and only if that's still what to ask.
 */
async function askNext(svc: CoreServices, input: { id: string; did: string }): Promise<Creation> {
  let creation = await load(svc, input.id, input.did);
  for (let i = 0; i < ASK_TRIES && creation.status === "talking"; i++) {
    const step = nextStep(creation);
    if (step.kind === "done") return save(svc, input.id, { ...withoutAsking(creation), status: "ready" });
    if (step.kind === "wait" || step.kind === "pick") return creation;

    // Written, but we stopped before it was voiced.
    let asking = creation.asking && sameStep(creation.asking, step) ? creation.asking : undefined;
    if (!asking) {
      asking = await writeQuestion(svc, creation, step);
      creation = await load(svc, input.id, input.did);
      if (creation.status !== "talking") return creation;
      if (!sameStep(nextStep(creation), step)) continue;
      creation = await save(svc, input.id, { ...creation, asking });
    }
    const turn = await speak(svc, creation, asking);
    creation = await load(svc, input.id, input.did);
    // They'd said enough, and went to meet who it made.
    if (creation.status !== "talking") return creation;
    if (sameStep(nextStep(creation), step)) return save(svc, input.id, { ...withoutAsking(creation), turns: [...creation.turns, turn] });
    creation = await save(svc, input.id, withoutAsking(creation));
  }
  return creation;
}

function withoutAsking({ asking: _, ...creation }: Creation): Creation {
  return creation;
}

type Askable = Pick<CreationQuestion, "attribute" | "candidates"> & { kind: CreationStep["kind"] };

/** Whether two are the same thing to ask. */
function sameStep(a: Askable, b: Askable): boolean {
  return a.kind === b.kind && a.attribute === b.attribute && a.candidates?.join() === b.candidates?.join();
}

/** The player picks an attribute's value: when asked to, or to change what Clef settled. */
export async function pickAttribute(
  svc: CoreServices,
  input: { id: string; did: string; attribute: string; value: string },
): Promise<CreationView> {
  let creation = await load(svc, input.id, input.did);
  if (creation.status === "confirmed") throw new CreationError("this character is already saved", "conflict");
  const attribute = asAttribute(input.attribute);
  if (!(input.value in attributeOptions(attribute))) {
    throw new CreationError(`${input.value} isn't an option for ${attribute}`, "invalid");
  }
  const { card: _card, suggestedAbilities: _abilities, ...rest } = creation;
  creation = await save(svc, input.id, {
    ...rest,
    settled: { ...creation.settled, [attribute]: { value: input.value, by: "player", at: svc.clock().toISOString() } },
  });
  return creation.status === "talking" ? advanceCreation(svc, input) : view(input.id, creation);
}

/** "That's not me": take back something Clef read in their answers, and don't read it into them again. */
export async function refuseAttribute(svc: CoreServices, input: { id: string; did: string; attribute: string }): Promise<CreationView> {
  const creation = await load(svc, input.id, input.did);
  if (creation.status !== "talking") throw new CreationError("the conversation is over", "conflict");
  const attribute = asAttribute(input.attribute);
  const read = creation.settled[attribute];
  if (read?.by !== "clef") throw new CreationError(`nothing was read about ${attribute}`, "conflict");
  // A question needs two answers to choose between.
  if (Object.keys(openOptions(creation, attribute)).length < 3) throw new CreationError("pick what they are instead", "conflict");
  const { [attribute]: _, ...settled } = creation.settled;
  return view(
    input.id,
    await save(svc, input.id, {
      ...creation,
      settled,
      refused: { ...creation.refused, [attribute]: [...(creation.refused?.[attribute] ?? []), read.value] },
      // The readings that said so go too, or the next question would be about it.
      turns: creation.turns.map((t) => (t.reading ? { ...t, reading: Object.fromEntries(Object.entries(t.reading).filter(([a]) => a !== attribute)) } : t)),
    }),
  );
}

/** The player confirms their character's name: what they said, or a corrected spelling. */
export async function confirmName(
  svc: CoreServices,
  input: { id: string; did: string; name: string },
): Promise<CreationView> {
  let creation = await load(svc, input.id, input.did);
  if (creation.status === "confirmed") throw new CreationError("this character is already saved", "conflict");
  const name = input.name.trim();
  if (!name) throw new CreationError("a name can't be empty", "invalid");
  creation = await save(svc, input.id, { ...creation, name: { ...creation.name, confirmed: name } });
  return creation.status === "talking" ? advanceCreation(svc, input) : view(input.id, creation);
}

/**
 * They've said enough, and want to meet somebody: name them, suggest whatever
 * isn't settled, and write the card. For someone with friends waiting, who
 * would rather say hello than answer ten questions. Nothing's kept until they
 * say so, and what was suggested is theirs to change first.
 */
export async function suggestCharacter(svc: CoreServices, input: { id: string; did: string; name?: string | undefined }): Promise<CreationView> {
  const creation = await load(svc, input.id, input.did);
  if (creation.status !== "talking") throw new CreationError("the conversation is over", "conflict");
  const confirmed = input.name?.trim() || creation.name.confirmed;
  if (!confirmed) throw new CreationError("confirm the character's name first", "conflict");
  if (!creation.turns.some((t) => t.reading)) throw new CreationError("there's nothing to go on yet", "conflict");
  await save(svc, input.id, {
    ...withoutAsking(creation),
    status: "ready",
    name: { ...creation.name, confirmed },
    settled: suggestRest(creation, svc.clock().toISOString()),
  });
  return proposeCharacter(svc, input);
}

/**
 * Once everything is settled: the card's front (the NarrativeWriter, from the
 * whole conversation) and Clef's suggested placement of the standard array.
 */
export async function proposeCharacter(svc: CoreServices, input: { id: string; did: string }): Promise<CreationView> {
  let creation = await load(svc, input.id, input.did);
  if (creation.status !== "ready") throw new CreationError("the conversation isn't finished", "conflict");
  const name = creation.name.confirmed;
  if (!name) throw new CreationError("confirm the character's name first", "conflict");

  const written = CharacterCard.parse(
    await svc.narrative.writeCard({ conversation: conversation(creation), name, settled: settledLabels(creation) }),
  );
  const card = isPlayerQuote(creation, written.quote)
    ? written
    : { ...written, quote: playerQuoteFrom(playerWords(creation)) };
  creation = await save(svc, input.id, { ...creation, card, suggestedAbilities: await suggestAbilities(svc, creation) });
  return view(input.id, creation);
}

/** "Not quite": a new take on one line of the card, and only that line. */
export async function reviseLine(
  svc: CoreServices,
  input: { id: string; did: string; line: CardLine },
): Promise<CreationView> {
  let creation = await load(svc, input.id, input.did);
  const { card } = creation;
  const name = creation.name.confirmed;
  if (!card || !name || creation.status !== "ready") throw new CreationError("there's no card to revise", "conflict");
  const { line } = input;
  if (line.field === "quirk" || line.field === "drive") {
    const list = line.field === "quirk" ? card.quirks : card.drives;
    if (!Number.isInteger(line.index) || line.index < 0 || line.index >= list.length) {
      throw new CreationError(`no ${line.field} ${line.index}`, "invalid");
    }
  }

  const text = (
    await svc.narrative.reviseCardLine({
      conversation: conversation(creation),
      name,
      settled: settledLabels(creation),
      card,
      line,
    })
  ).trim();
  const next = { ...card };
  if (line.field === "concept") next.concept = text;
  if (line.field === "quote") {
    // Still the player's own words, or the card keeps the quote it had.
    if (isPlayerQuote(creation, text)) next.quote = text;
  }
  if (line.field === "quirk") next.quirks = card.quirks.map((q, i) => (i === line.index ? text : q));
  if (line.field === "drive") next.drives = card.drives.map((d, i) => (i === line.index ? text : d));
  creation = await save(svc, input.id, { ...creation, card: CharacterCard.parse(next) });
  return view(input.id, creation);
}

export interface ConfirmCharacterInput {
  id: string;
  did: PlayerDid;
  /** The standard array as the player placed it. */
  abilities: AbilityScores;
  /** The background's +2/+1 or +1/+1/+1, as the player chose. */
  backgroundIncreases: BackgroundIncreases;
  /** They were told it'll be public in their own account. */
  toAccount?: boolean;
}

/**
 * Save the character: a profile and its first sheet version (through
 * sheets.ts, the only sheet writer). The creation is kept, marked confirmed.
 */
export async function confirmCharacter(
  svc: CoreServices,
  input: ConfirmCharacterInput,
): Promise<CreationView & { characterId: string; sheet: StrongRef }> {
  let creation = await load(svc, input.id, input.did);
  const { card } = creation;
  const name = creation.name.confirmed;
  if (creation.status !== "ready" || !card || !name) {
    throw new CreationError("the card isn't ready to confirm", "conflict");
  }
  if (!isStandardArray(input.abilities)) {
    throw new CreationError("ability scores must be the standard array, each used once", "invalid");
  }
  const cls = creation.settled.class?.value as SrdClass;
  const background = creation.settled.background!.value;
  let abilities: AbilityScores;
  try {
    abilities = applyBackgroundIncreases(input.abilities, background, input.backgroundIncreases);
  } catch (err) {
    throw new CreationError((err as Error).message, "invalid");
  }

  const now = svc.clock().toISOString();
  const rkey = TID.nextStr();
  const characterId = `char.${rkey}`;
  const profile: CharacterProfile = {
    player: input.did,
    displayName: name,
    concept: card.concept,
    drives: card.drives,
    createdAt: now,
  };
  await svc.store.putCharacter(characterId, profile);

  const sheet: CharacterSheet = {
    character: `at://${input.did}/${Collections.characterProfile}/${rkey}`,
    class: cls,
    species: creation.settled.species!.value,
    background,
    abilities,
    features: startingFeatures(cls, background),
    advancements: [],
    traits: CREATION_ATTRIBUTES.filter(isPersonality).flatMap((axis) => {
      const s = creation.settled[axis];
      return s ? [{ name: axis, value: s.value }] : [];
    }),
    quirks: card.quirks,
    equipment: startingKitFor(cls, background, "start"),
    createdAt: now,
  };
  const ref = await writeSheetVersion(svc, characterId, sheet);
  creation = await save(svc, input.id, { ...creation, status: "confirmed", character: characterId });
  if (input.toAccount) await agreeToPublish(svc, { characterId, did: input.did });
  return { ...view(input.id, creation), characterId, sheet: ref };
}

// --- internals ---------------------------------------------------------------

function replaceLast(creation: Creation, turn: CreationTurn): Creation {
  return { ...creation, turns: [...creation.turns.slice(0, -1), turn] };
}

/** A reply's words, if Antiphony has them; "unheard" if it tried and there are none to have. */
async function hearReply(
  svc: CoreServices,
  promptUri: string,
  replyUri: string,
  player: PlayerDid,
): Promise<{ transcript: string } | "pending" | "unheard"> {
  const own = inSpaceOf(replyUri, player);
  const reply = own ? await readFromAccount(svc, replyUri) : (await svc.antiphony.listReplies(promptUri)).find((r) => r.uri === replyUri);
  const transcript = reply?.transcript?.trim();
  if (transcript) return { transcript };
  // They deleted it from their account before we'd heard it.
  if (own && !reply) return "unheard";
  if (!reply || reply.transcription === "pending") return "pending";
  if (!reply.transcription && !own) {
    // Recorded before Bardcast asked for transcripts: ask now.
    await svc.antiphony.requestTranscript({ replyUri, actingDid: player });
    return "pending";
  }
  if (reply.transcription === "failed") await reportFailure(svc, "transcript", replyUri, new Error("Antiphony couldn't transcribe it."));
  // Failed, skipped, or transcribed to nothing (silence).
  return "unheard";
}

/** What the narrator says next: written for them, or a fixed line. */
async function writeQuestion(svc: CoreServices, creation: Creation, step: Extract<CreationStep, { kind: "opener" | "name" | "ask" | "choose" }>): Promise<CreationQuestion> {
  let question: string;
  switch (step.kind) {
    case "opener":
      question = OPENERS.nobody;
      break;
    case "name":
      question = NAME_QUESTION;
      break;
    case "choose":
      question = chooseQuestion(step.attribute, step.candidates);
      break;
    case "ask": {
      const options = attributeOptions(step.attribute);
      const [a, b] = step.candidates;
      question = await svc.narrative.writeQuestion({
        conversation: conversation(creation),
        ...(creation.name.confirmed ? { name: creation.name.confirmed } : {}),
        attribute: step.attribute,
        candidates: [
          { key: a, meaning: options[a] ?? a },
          { key: b, meaning: options[b] ?? b },
        ],
      });
      break;
    }
  }
  return { ...step, question: question.trim().slice(0, 1000) };
}

/** Voice a question and post it as a prompt in the player's space. */
async function speak(svc: CoreServices, creation: Creation, asking: CreationQuestion): Promise<CreationTurn> {
  const { question } = asking;
  let audio: Blob | undefined;
  try {
    ({ audio } = await svc.audio.renderLine({ text: question }));
  } catch (err) {
    // The UI already handles an unvoiced question ("Read it out to yourself");
    // don't block session zero if TTS fails.
    await reportFailure(svc, "voicing", `question for ${creation.player}`, err);
  }

  const basePrompt = {
    title: question,
    // The narrator's question is Bardcast's, so Bardcast's DID is its author
    // segment. The player is the acting actor only because they are the only DID
    // this conversation has.
    actingDid: creation.player as PlayerDid,
    space: await creationSpace(svc, creation.player),
    spaceAuthor: "authority" as const,
  };

  let prompt;
  if (audio) {
    try {
      prompt = await svc.antiphony.createPrompt({ ...basePrompt, audio });
    } catch (err) {
      if (isAudioAttachmentError(err)) {
        // Cached/stub opener audio can collide across player spaces (409 AUDIO_PLACEMENT)
        // or stub bytes may be rejected by Antiphony; fall back to an unvoiced prompt.
        console.warn("[creation] narrator audio upload rejected; retrying unvoiced prompt:", err);
        prompt = await svc.antiphony.createPrompt(basePrompt);
      } else {
        throw err;
      }
    }
  } else {
    prompt = await svc.antiphony.createPrompt(basePrompt);
  }
  return { ...asking, prompt: { uri: prompt.uri, cid: prompt.cid }, askedAt: svc.clock().toISOString() };
}

function isAudioAttachmentError(err: unknown): boolean {
  if (!(err instanceof AntiphonyError)) return false;
  return err.code === "AUDIO_PLACEMENT" || err.status === 400 || err.status === 415 || err.status === 422;
}

/**
 * Clef reads the whole conversation against every unsettled attribute. Its
 * reading goes on the latest turn; anything it now reads clearly is settled.
 * The answer to the name question becomes the name the player is asked to
 * confirm.
 */
async function read(svc: CoreServices, creation: Creation): Promise<Creation> {
  const attributes = unsettledAttributes(creation);
  const questions: Record<string, ChoiceQuestion> = {};
  for (const attribute of attributes) {
    questions[attribute] = {
      type: "choice",
      instructions:
        `The player is describing the character they are about to play, answering a narrator's questions. ` +
        `${attributeQuestion(attribute)} Answer "${UNCLEAR_TRAIT_VALUE}" if their answers don't clearly say.`,
      criteria: { ...openOptions(creation, attribute), [UNCLEAR_TRAIT_VALUE]: "Their answers don't say" },
    };
  }
  const answers = attributes.length
    ? await svc.decisions.decide({ state: { conversation: conversation(creation) }, questions })
    : {};

  const now = svc.clock().toISOString();
  const reading: Record<string, Record<string, number>> = {};
  const settled = { ...creation.settled };
  for (const attribute of attributes) {
    const answer = answers[attribute];
    if (!answer) continue;
    const allowed = questions[attribute]!.criteria;
    const probabilities = Object.fromEntries(
      Object.entries(answer.probabilities).filter(([k, p]) => k in allowed && Number.isFinite(p)).map(([k, p]) => [k, clamp01(p)]),
    );
    reading[attribute] = probabilities;
    const settledNow = settles(probabilities);
    if (settledNow) settled[attribute] = { ...settledNow, by: "clef", at: now };
  }

  const last = creation.turns.at(-1)!;
  const name =
    last.kind === "name" && last.reply?.transcript ? { ...creation.name, heard: last.reply.transcript.slice(0, 200) } : creation.name;
  return { ...replaceLast(creation, { ...last, reading }), settled, name };
}

const LEANING = ["not at all", "a little", "a fair amount", "a lot", "above all else"];

/** Clef's suggestion for the standard array: how much the character leans on each ability. */
async function suggestAbilities(svc: CoreServices, creation: Creation): Promise<AbilityScores> {
  const cls = creation.settled.class?.value;
  const primary = cls ? getClass(cls)?.primaryAbility.description : undefined;
  const questions = Object.fromEntries(
    ABILITY_SCORES.map((ability): [AbilityScore, ScoreQuestion] => [
      ability,
      {
        type: "score",
        instructions: `From the player's answers, how much does this character rely on ${ability}?`,
        criteria: LEANING,
      },
    ]),
  ) as Record<AbilityScore, ScoreQuestion>;
  const answers = await svc.decisions.decide({
    state: {
      conversation: conversation(creation),
      ...(cls ? { class: optionLabel("class", cls) } : {}),
      ...(primary ? { classPrimaryAbility: primary } : {}),
    },
    questions,
  });
  return placeStandardArray(Object.fromEntries(ABILITY_SCORES.map((a) => [a, answers[a].score])));
}

function settledLabels(creation: Creation): Record<string, string> {
  return Object.fromEntries(
    Object.entries(creation.settled).map(([attribute, s]) => [attribute, optionLabel(attribute as CreationAttribute, s!.value)]),
  );
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

function asAttribute(value: string): CreationAttribute {
  if (!(CREATION_ATTRIBUTES as readonly string[]).includes(value)) {
    throw new CreationError(`${value} isn't something session zero settles`, "invalid");
  }
  return value as CreationAttribute;
}
