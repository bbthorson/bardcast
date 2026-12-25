import { Button, Dialog, Page, SealMark, SpeakingAs } from "@bardcast/app-kit";
import { voiceHues } from "@bardcast/brand";
import {
  answersOf,
  chapterPost,
  episodeMessage,
  isAnswered,
  myQuestions,
  placeTemplate,
  PROCESSING_STATUSES,
  promptIsFor,
  questionKey,
  questionMessage,
  TABLE_POST,
  toldSince,
  type CampaignDetail,
  type ChatNote,
  type ChatPost,
  type PartyReadiness,
  type PlaceForPlayer,
  type Player,
  type PromptWithAnswers,
  type RpgActorSpriteView,
} from "@bardcast/domain";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fetchCampaignDetail, fetchCampaignPrompts, fetchMyRpgActor, fetchPartyReadiness, fetchPlace, moveToTableApi, sayOnPathApi, submitPromptReplyApi, talkApi, tellSecretApi } from "../api.js";
import { chapterViews } from "../components/campaign/chapterView.js";
import { GatheringChapter, ToldChapter } from "../components/campaign/chapters.js";
import { LeaveDialog } from "../components/campaign/LeaveDialog.js";
import { notesIn, useChat } from "../components/campaign/chat.js";
import { PlayThrough } from "../components/campaign/notes.js";
import { NotePost, QuestionPost, Replies, TablePost, WidePost, type Speaker } from "../components/campaign/Post.js";
import { TalkDock, targetKey, type Target } from "../components/campaign/TalkDock.js";
import { PlaceScene, type SceneCharacter } from "../components/place/PlaceScene.js";
import { PassingWoods } from "../components/Backdrop.js";
import { Narration } from "../components/Stage.js";
import { campaign, dm, party, type ChapterView, type PartyMember } from "../fixtures/gawain.js";
import { useLiveCampaign } from "../live.js";
import { memberName, memberShortName } from "../names.js";
import { path } from "../routes.js";
import { imprintFrom, playerSeal, type MySeal } from "../seal.js";
import { answerCount } from "../tables.js";
import { LoadFailed, Stop } from "../ui.js";

const EMPTY_PROMPTS: PromptWithAnswers[] = [];
/** How far back a link to one post is followed. */
const PAGES_BACK = 6;
const TABLE: Target = { is: "reply", under: TABLE_POST, name: "the table" };
/** This close to the end counts as being there. */
const NEAR_END = 150;

/** The sample campaign's own question and chapters. There's nobody to ask for them. */
const SAMPLE_QUESTION = {
  campaign: "at://did:web:bardcast.app/app.bardcast.campaign/sample",
  title: campaign.prompt.text,
  audience: [],
  intent: "story",
  heardBy: "party",
  createdAt: "",
} as unknown as PromptWithAnswers;
const SAMPLE_POSTS: ChatPost[] = [
  ...campaign.chapters.flatMap((ch, i): ChatPost[] => (ch.state === "told" ? [{ key: chapterPost(i + 1), kind: "chapter", chapter: i + 1, at: "" }] : [])),
  { key: "question", kind: "question", at: "" },
];

/**
 * A campaign as a group chat (docs/table-talk.md): oldest at the top, newest at
 * the bottom, and the wax to talk into always under your thumb. Main posts are
 * the game: the DM's questions, what the characters say, places and episodes.
 * Under each, people talk as themselves. Between places they're on the path
 * (docs/play.md), where it's the characters talking, to each other.
 *
 * Connects to the orchestrator for live campaign state. Only the sample table
 * (`campaign.id`) falls back to the Sir Gawain fixture; a real campaign shows
 * what the orchestrator has, even when that is an empty party or no chapters.
 */
export function CampaignProgress({
  campaignId,
  player,
  sent,
  onAnswered,
  mySeal,
  heard,
  onHeard,
  episode,
  question,
  post: cameForPost,
  onLeft,
}: {
  campaignId?: string;
  player: Player;
  /** Questions answered since the page loaded, by their Antiphony uri. */
  sent: ReadonlySet<string>;
  onAnswered: (promptUri: string) => void;
  mySeal: MySeal;
  /** The last chapter played here since the page loaded; 0 for none. */
  heard: number;
  onHeard: (campaignId: string, chapter: number) => void;
  /** Came for this chapter (from an alert, or home): go straight to it. */
  episode: number | undefined;
  /** Came for this question (`questionKey`): ask it before any newer one. */
  question: string | undefined;
  /** Came for what's been said under this post. */
  post: string | undefined;
  /** They've left this campaign. */
  onLeft: () => void;
}) {
  const cId = campaignId || campaign.id;
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [loadedState, setLoadedState] = useState<{
    campaignData: CampaignDetail | null;
    prompts: PromptWithAnswers[];
    readiness: PartyReadiness | null;
    place: PlaceForPlayer | null;
    load: "loading" | "ready" | "missing" | "failed";
  }>({ campaignData: null, prompts: EMPTY_PROMPTS, readiness: null, place: null, load: "loading" });
  const isCurrent = loadedFor === cId;
  const campaignData = isCurrent ? loadedState.campaignData : null;
  const prompts = isCurrent ? loadedState.prompts : EMPTY_PROMPTS;
  const readiness = isCurrent ? loadedState.readiness : null;
  const place = isCurrent ? loadedState.place : null;
  const load = isCurrent ? loadedState.load : "loading";
  const isSample = !campaignId || campaignId === campaign.id;
  /** What they've picked to say next, over what the button would do by itself. */
  const [chosen, setChosen] = useState<Target | null>(null);
  /** What they're saying right now: a newer message mustn't take its place. */
  const [pinned, setPinned] = useState<Target | null>(null);
  const [round, setRound] = useState(0);
  const [sealPressed, setSealPressed] = useState(false);
  const [seeingParty, setSeeingParty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  /**
   * Someone's first answer to the whole party also presses their seal. Only those: a
   * mark everyone sees is never made from something said in private.
   */
  const pressSeal = async (audio: Blob) => {
    const imprint = await imprintFrom(audio);
    if (!imprint) return;
    await mySeal.press(imprint);
    setSealPressed(true);
  };

  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  useLiveCampaign(isSample ? null : cId, reload);

  // A reload keeps what's on screen (a sent answer refreshes in place) until the new state is in.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const detail = await fetchCampaignDetail(cId);
      if (!detail) return { campaignData: null, prompts: [], readiness: null, place: null, load: "missing" as const };
      const charIds = detail.party.map((p) => p.id);
      const [promptList, ready, open] = await Promise.all([
        fetchCampaignPrompts(cId),
        charIds.length > 0 ? fetchPartyReadiness(cId, charIds) : Promise.resolve(null),
        // The questions are all listed anyway, so the page works without the room. The DM's side of it is in the console.
        detail.campaign.dm === player.did ? null : fetchPlace(cId).catch(() => null),
      ]);
      return { campaignData: detail, prompts: promptList, readiness: ready, place: open, load: "ready" as const };
    })()
      .catch(() => null)
      .then((next) => {
        if (cancelled) return;
        setLoadedFor(cId);
        setLoadedState((prev) => next ?? (prev.load === "ready" && prev.campaignData?.id === cId ? prev : { campaignData: null, prompts: [], readiness: null, place: null, load: "failed" }));
      });
    return () => {
      cancelled = true;
    };
  }, [cId, attempt, player.did]);

  // Their own rpg.actor sprite walks the room if they have one; otherwise a drawn figure does.
  const [mySprite, setMySprite] = useState<RpgActorSpriteView>();
  const inRoom = place !== null;
  useEffect(() => {
    if (!inRoom) return;
    let cancelled = false;
    fetchMyRpgActor(player.did).then(
      ({ actor }) => {
        if (!cancelled) setMySprite(actor?.sprite);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [inRoom, player.did]);

  const chat = useChat(isSample ? null : cId, attempt);
  const posts = isSample ? SAMPLE_POSTS : chat.posts;

  const partyList: PartyMember[] = useMemo(() => {
    if (!campaignData?.party || campaignData.party.length === 0) {
      return isSample ? party : [];
    }
    return campaignData.party.map((p, idx) => {
      const defaultFixture = party.find((fp) => fp.id === p.id);
      const r = readiness?.perCharacter[p.id];
      return {
        id: p.id,
        name: memberName(p),
        shortName: memberShortName(p),
        player: p.player,
        // Theirs may have been pressed since this campaign loaded.
        imprint: p.player === player.did ? (mySeal.imprint ?? p.imprint ?? null) : (p.imprint ?? null),
        hue: defaultFixture?.hue ?? voiceHues[idx % voiceHues.length]!,
        confidentTraits: defaultFixture?.confidentTraits ?? 0,
        exemplars: defaultFixture?.exemplars ?? 0,
        voice: r ? (r.voice.progress > 0 ? "ivc" : "unlinked") : defaultFixture?.voice ?? "unlinked",
      };
    });
  }, [campaignData, readiness, isSample, player.did, mySeal.imprint]);

  const mySeat = useMemo(
    () => campaignData?.party.find((p) => p.player === player.did) ?? null,
    [campaignData, player.did],
  );

  const isDm = Boolean(campaignData && campaignData.campaign.dm === player.did);

  const chapterList = useMemo((): ChapterView[] => {
    if (isSample && !campaignData?.chapters.length) return campaign.chapters.map((ch, i) => ({ ...ch, index: i + 1 }));
    return chapterViews(campaignData?.chapters ?? [], partyList);
  }, [campaignData, isSample, partyList]);

  const title = campaignData?.campaign.title || (isSample ? campaign.title : "");
  const eyebrow = campaignData?.campaign.premise || (isSample ? campaign.eyebrow : "");

  const seals = useMemo(
    () => Object.fromEntries(partyList.map((p) => [p.id, playerSeal(p.player ?? p.id, p.imprint, { hue: p.hue, bars: 29 })])),
    [partyList],
  );
  const dmDid = campaignData?.campaign.dm;
  const dmImprint = (dmDid === player.did ? mySeal.imprint : null) ?? campaignData?.dmImprint;
  const dmSeal = useMemo(() => playerSeal(dmDid ?? dm.seed, dmImprint, { bone: true, bars: 29 }), [dmDid, dmImprint]);
  const dmSpeaker: Speaker = { name: isDm ? "DM" : "Your DM", handle: campaignData ? campaignData.dmHandle : dm.handle.slice(1), seal: dmSeal, you: isDm };

  const whoIs = (did: string): Speaker => {
    const member = partyList.find((p) => p.player === did);
    if (member) return { name: member.shortName, handle: campaignData?.party.find((p) => p.player === did)?.handle, hue: member.hue, seal: seals[member.id]!, you: did === player.did };
    return did === dmDid ? dmSpeaker : { name: "Someone who left", seal: playerSeal(did, null), you: false };
  };

  /** The same, in the middle of a sentence. */
  const nameFor = (did: string) => whoIs(did).name.replace(/^(Your DM|Someone)/, (n) => (n === "Your DM" ? "your DM" : "someone"));

  const byUri = useMemo(() => new Map(prompts.map((p) => [p.antiphonyPromptUri, p])), [prompts]);
  const nameOf = (id: string) => partyList.find((p) => p.id === id)?.shortName ?? "a new player";

  /** The question waiting on them: the one a link brought them for, or the newest. */
  const waiting = useMemo((): Target | null => {
    if (isSample) return { is: "turn", prompt: SAMPLE_QUESTION };
    if (!mySeat) return null;
    const { ask } = myQuestions({ prompts, chapters: campaignData?.chapters ?? [] }, player.did, mySeat.id, sent);
    const prompt = (question && ask.find((p) => questionKey(p) === question)) || ask[0];
    return prompt?.antiphonyPromptUri ? { is: "turn", prompt } : null;
  }, [isSample, mySeat, prompts, campaignData, player.did, sent, question]);

  /** On the path, and there's somebody for them to say it as. A DM who isn't playing speaks as the DM. */
  const canSpeak = Boolean(mySeat?.profile) || (isDm && !mySeat);
  const onPath = chat.path !== undefined && canSpeak;
  const starter = onPath ? chat.path?.starter : undefined;

  /** The newest thing somebody else said, to answer without going looking for it. */
  const newest = ((): Target => {
    const mine = (did: string | undefined) => did === player.did;
    for (const p of [...(posts ?? [])].reverse()) {
      if (!p.replies || (p.path && !canSpeak)) continue;
      const by = p.kind === "question" ? dmDid : p.note?.player;
      if (p.kind === "table") return TABLE;
      const path = p.path !== undefined;
      if (!by) return { is: "reply", under: p.key, name: "the episode" };
      if (!mine(by)) return { is: "reply", under: p.key, name: nameFor(by), path };
      const back = [...p.replies.latest].reverse().find((n) => !mine(n.player));
      if (back) return { is: "reply", under: p.key, to: back.uri, name: nameFor(back.player), path };
    }
    return TABLE;
  })();

  // When it's gone quiet, what's offered is a new thing to say, not an old one to answer.
  const walking: Target | null = onPath ? { is: "path", asks: starter?.asks } : null;
  const target = pinned ?? chosen ?? waiting ?? (starter ? walking! : newest);
  const turn = target.is === "turn" ? target.prompt : null;
  const others = [waiting, walking, newest, TABLE, mySeat ? ({ is: "secret" } as const) : null].flatMap((t, i, all) =>
    t && targetKey(t) !== targetKey(target) && all.findIndex((x) => x && targetKey(x) === targetKey(t)) === i ? [t] : [],
  );

  /** The place the party is in: who's there, and a marker for each spot with something for this player. */
  const room = useMemo(() => {
    if (!place || !mySeat) return null;
    const byUri = new Map(prompts.map((p) => [p.antiphonyPromptUri, p]));
    const moments = place.moments.flatMap((m) => {
      const prompt = byUri.get(m.promptUri);
      return prompt ? [{ ...m, done: isAnswered(prompt, mySeat.id, sent) }] : [];
    });
    const left = moments.filter((m) => !m.done).length;
    const characters: SceneCharacter[] = partyList.map((p) => ({
      id: p.id,
      name: p.shortName,
      hue: p.hue,
      isMe: p.id === mySeat.id,
      // TODO(bardcast): everyone else's rpg.actor sprite, once the campaign detail carries them.
      sprite: p.id === mySeat.id ? mySprite : undefined,
    }));
    return {
      template: place.template,
      name: place.name,
      moments,
      characters,
      markers: [...new Set(moments.map((m) => m.spot))].map((spot) => {
        const here = moments.filter((m) => m.spot === spot);
        return { spot, done: here.every((m) => m.done), selected: here.some((m) => m.promptUri === turn?.antiphonyPromptUri) };
      }),
      line: moments.length === 0 ? "Nothing for you here yet." : left === 0 ? "You've done everything here for now." : left === 1 ? "One thing left for you to do here." : `${left} things to do here. Tap one to go over.`,
    };
  }, [place, mySeat, prompts, sent, partyList, mySprite, turn]);

  /** Go over to a spot: whatever's still unanswered there first. Tapping it again shows the next thing there. */
  const goTo = (spot: string) => {
    const here = room?.moments.filter((m) => m.spot === spot) ?? [];
    const open = here.filter((m) => !m.done);
    const among = open.length > 0 ? open : here;
    const next = among[(among.findIndex((m) => m.promptUri === turn?.antiphonyPromptUri) + 1) % among.length];
    if (!next) return;
    const prompt = prompts.find((p) => p.antiphonyPromptUri === next.promptUri);
    if (prompt) setChosen({ is: "turn", prompt });
  };
  const liveCampaignId = campaignData?.id ?? campaignId ?? campaign.id;

  // --- Where on the chat they are. It opens at the end, and stays there unless they've scrolled up. ---
  const atEnd = useRef(true);
  const arrived = useRef(false);
  const looked = useRef(0);
  /** Go here once it's on the page. */
  const goAfter = useRef<string | null>(null);
  /** Measured from the end, so what's fetched above doesn't move what they're reading. */
  const keepPlace = useRef<number | null>(null);
  const lastSeen = useRef<string | undefined>(undefined);
  const [below, setBelow] = useState(false);
  const toEnd = useCallback(() => window.scrollTo(0, document.documentElement.scrollHeight), []);
  const wants = cameForPost ?? (episode ? chapterPost(episode) : undefined);
  const { earlier, openThread } = chat;
  const lastKey = posts?.at(-1)?.key;
  const ready = posts !== null && (isSample || load === "ready");

  useEffect(() => {
    const onScroll = () => {
      atEnd.current = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - NEAR_END;
      if (atEnd.current) setBelow(false);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useLayoutEffect(() => {
    if (!ready) return;
    if (!arrived.current) {
      const found = wants ? document.getElementById(wants) : null;
      if (wants && !found && earlier && looked.current++ < PAGES_BACK) {
        void earlier().catch(() => undefined);
        return;
      }
      arrived.current = true;
      if (found) {
        atEnd.current = false;
        found.scrollIntoView();
        if (cameForPost) void openThread(cameForPost).catch(() => undefined);
      } else toEnd();
    } else if (goAfter.current && document.getElementById(goAfter.current)) {
      document.getElementById(goAfter.current)!.scrollIntoView({ block: "end" });
      goAfter.current = null;
    } else if (keepPlace.current !== null) {
      window.scrollTo(0, document.documentElement.scrollHeight - keepPlace.current);
      keepPlace.current = null;
    } else if (atEnd.current) toEnd();
    else if (lastSeen.current !== undefined && lastKey !== lastSeen.current) setBelow(true);
    lastSeen.current = lastKey;
    // A question is only drawn once `prompts` has it, and a chapter once `chapterList` does.
  }, [ready, chat.posts, prompts, chapterList, lastKey, wants, cameForPost, earlier, openThread, toEnd]);

  // The dock grows while they record. The last message shouldn't slide under it.
  const dock = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return undefined;
      const seen = new ResizeObserver(() => {
        if (atEnd.current) toEnd();
      });
      seen.observe(el);
      return () => seen.disconnect();
    },
    [toEnd],
  );

  const [fetching, setFetching] = useState<"no" | "yes" | "failed">("no");
  const seeEarlier = async () => {
    if (!earlier) return;
    setFetching("yes");
    keepPlace.current = document.documentElement.scrollHeight - window.scrollY;
    setFetching(await earlier().then(() => "no" as const, () => "failed" as const));
  };

  const send = async (to: Target, audio: Blob, note: string) => {
    setSealPressed(false);
    if (to.is === "turn") {
      const promptUri = to.prompt.antiphonyPromptUri!;
      await submitPromptReplyApi({ campaignId: liveCampaignId, characterId: mySeat!.id, promptUri, audio, ...(note ? { text: note } : {}) }, player.did);
      if (to.prompt.heardBy === "party" && mySeal.imprint === null) void pressSeal(audio).catch(() => undefined);
      onAnswered(promptUri);
    } else if (to.is === "secret") {
      await tellSecretApi(liveCampaignId, audio);
    } else if (to.is === "path") {
      await sayOnPathApi(liveCampaignId, { asks: to.asks, audio });
    } else {
      await talkApi(liveCampaignId, { under: to.under, to: to.to, inCharacter: to.path === true, audio });
    }
    // Sent, whatever happens to the page after this.
    if (to.is === "reply") goAfter.current = to.under;
    else atEnd.current = true;
    setChosen(null);
    setPinned(null);
    setRound((n) => n + 1);
    // A reply can be under something further back than the newest page.
    if (to.is === "reply") void chat.renew().catch(reload);
    else reload();
  };

  if (!isSample && load !== "ready") {
    return (
      <Page>
        {load === "failed" ? (
          <LoadFailed
            what="this campaign"
            onRetry={() => {
              setLoadedFor(null);
              reload();
            }}
          />
        ) : (
          <p className="type-muted">{load === "loading" ? "Loading campaign…" : "We couldn't find that campaign, or you're not in it. If you should be, ask your DM for an invite link."}</p>
        )}
      </Page>
    );
  }

  /** "That was me". It's somewhere else in the chat now, so look at all of it again. */
  const move = pinned
    ? undefined
    : async (note: ChatNote) => {
        await moveToTableApi(liveCampaignId, note.uri);
        setChosen(null);
        await chat.renew().catch(reload);
      };

  const told = campaignData?.chapters ?? [];
  const replyTo = (p: ChatPost, name: string) => (n?: ChatNote) => setChosen({ is: "reply", under: p.key, to: n?.uri, name: n ? nameFor(n.player) : name, path: p.path !== undefined });
  const show = (p: ChatPost) => {
    const replies = (name: string) => <Replies post={p} whole={chat.whole.has(p.key)} whoIs={whoIs} onOpen={async () => {
      atEnd.current = false;
      await openThread(p.key);
    }} onMove={move} onReply={pinned || (p.path && !canSpeak) ? undefined : replyTo(p, name)} />;

    if (p.kind === "table") return <TablePost key={p.key} post={p}>{replies("the table")}</TablePost>;
    if (p.kind === "answer" || p.kind === "secret") return <NotePost key={p.key} post={p} whoIs={whoIs} onMove={move}>{replies(p.note!.player === player.did ? "your own" : nameFor(p.note!.player))}</NotePost>;
    if (p.kind === "place") {
      // Only the place they're in now is drawn. The ones before it are part of the story.
      const here = room && p.place === room.name && p.key === posts!.filter((x) => x.kind === "place").at(-1)?.key;
      return (
        <article key={p.key} id={p.key} className="flex scroll-mt-20 flex-col gap-2">
          <Narration>
            <span className="type-eyebrow block">The party reached</span>
            {p.place}
          </Narration>
          {here && (
            <section aria-label={room.name} className="overflow-hidden rounded-card shadow-card">
              <PlaceScene template={room.template} characters={room.characters} markers={room.markers} onPick={goTo} disabled={pinned !== null} />
              <p className="surface-vellum type-muted px-4 py-3">{room.line}</p>
            </section>
          )}
        </article>
      );
    }
    if (p.kind === "chapter") {
      const ch = chapterList.find((c) => c.index === p.chapter);
      if (!ch) return null;
      return (
        <WidePost key={p.key} id={p.key} under={replies("the episode")}>
          <Stop numeral={ch.numeral} className="absolute -top-5.5 left-1/2 z-1 -ml-5.5" />
          <ToldChapter
            ch={ch}
            partyList={partyList}
            share={campaignData ? episodeMessage(campaignData.id, campaignData.campaign.title, { index: p.chapter!, title: ch.title }) : null}
            isNew={!isDm && campaignData !== null && p.chapter! > Math.max(heard, campaignData.heardThrough ?? 0)}
            onStart={() => {
              if (campaignData) onHeard(campaignData.id, p.chapter!);
            }}
          />
        </WidePost>
      );
    }
    const prompt = isSample ? SAMPLE_QUESTION : byUri.get(p.key);
    if (!prompt) return null;
    const over = toldSince(prompt, told);
    const answers = over ? undefined : answersOf(prompt, mySeat?.id ?? null, sent);
    const mine = Boolean(mySeat && promptIsFor(prompt, player.did, mySeat.id));
    const spot = room?.moments.find((m) => m.promptUri === p.key)?.spot;
    const askedOf = prompt.audience.map((uri) => partyList.find((m) => uri === `at://${m.id}` || uri === `at://${m.player}`)).flatMap((m) => (m ? [m.player === player.did ? "you" : m.shortName] : []));
    return (
      <QuestionPost
        key={p.key}
        post={p}
        prompt={prompt}
        dm={dmSpeaker}
        meta={(spot && room && placeTemplate(room.template).spots.find((s) => s.id === spot)?.label.toLowerCase()) || (askedOf.length > 0 ? `to ${askedOf.join(" and ")}` : undefined)}
        status={answers && (answers.answered.length > 0 || isDm) ? answerCount(answers, nameOf) : undefined}
        share={isDm && campaignData && answers?.waiting.length ? questionMessage(campaignData.id, campaignData.campaign.title, prompt) : null}
        onAnswer={mine && !over && !pinned && turn !== prompt ? () => setChosen({ is: "turn", prompt }) : undefined}
        again={Boolean(mySeat && isAnswered(prompt, mySeat.id, sent))}
      >
        {replies(isDm ? "your own question" : "your DM")}
      </QuestionPost>
    );
  };
  /** The words a reply answers, so it's never mistaken for another by the same person. */
  const aboutOf = (t: Target & { is: "reply" }) => {
    const p = posts?.find((x) => x.key === t.under);
    const said = t.to ? p?.replies?.latest.find((n) => n.uri === t.to)?.transcript : p?.kind === "question" ? byUri.get(p.key)?.title : p?.kind === "chapter" ? chapterList.find((c) => c.index === p.chapter)?.title : p?.note?.transcript;
    return said && `“${said}”`;
  };
  const coming = chapterList.find((c) => c.state === "gathering");
  const making = coming?.pipelineStatus && PROCESSING_STATUSES.has(coming.pipelineStatus) ? coming : undefined;

  return (
    // Here they speak as their character, in its colour.
    <SpeakingAs value={(mySeat && seals[mySeat.id]) ?? (isDm ? dmSeal : null)}>
      {chat.path && <PassingWoods />}
      <PlayThrough notes={notesIn(posts ?? [])} renew={async () => notesIn(await chat.renew())}>
        <Page className="flex flex-1 flex-col p-0">
          <div className="surface-felt sticky top-0 z-2 flex items-center gap-3 border-b border-felt-line px-5 py-1.5">
            <h1 className="min-w-0 flex-1 truncate font-display text-name">{title}</h1>
            {partyList.length > 0 && (
              <Button look="bare" aria-haspopup="dialog" aria-label="The party, and who's ready" className="flex min-h-11 items-center" onClick={() => setSeeingParty(true)}>
                {partyList.map((p) => (
                  <SealMark key={p.id} seal={seals[p.id]!} size={30} className="-ml-1.5" />
                ))}
              </Button>
            )}
            {isDm && (
              <Button look="tiny" href={path.dm(liveCampaignId)}>
                Console ›
              </Button>
            )}
          </div>

          <div className="flex flex-1 flex-col gap-6 px-4 pt-5 pb-6">
            {earlier ? (
              <Button look="paper" className="self-center" disabled={fetching === "yes"} onClick={() => void seeEarlier()}>
                {fetching === "yes" ? "Loading…" : fetching === "failed" ? "That didn't load. Try again" : "Earlier"}
              </Button>
            ) : (
              eyebrow && <Narration>{eyebrow}</Narration>
            )}
            {partyList.length === 0 && <p className="card type-muted">No one has joined yet. Your players will show up here once they do.</p>}
            {posts ? posts.map(show) : chat.failed ? <LoadFailed what="what's been said" onRetry={reload} /> : <p className="type-muted">Loading…</p>}
            {making && <Narration>{making.pipelineStatus === "writing" ? "The next chapter is being written." : "The next chapter is being recorded."}</Narration>}
            {starter && (
              <Narration>
                <span className="type-eyebrow block">On the path</span>
                {starter.line}
              </Narration>
            )}
          </div>

            <TalkDock
              ref={dock}
              target={target}
              others={others}
              round={round}
              about={target.is === "reply" ? aboutOf(target) : undefined}
              character={isSample ? partyList.find((p) => p.id === campaign.prompt.to)?.shortName : mySeat?.profile ? memberShortName(mySeat) : undefined}
              companions={partyList.flatMap((p) => (p.player && p.player !== player.did && campaignData?.party.some((m) => m.id === p.id && m.profile) ? [{ did: p.player, name: p.shortName }] : []))}
              pressed={(sealPressed && mySeat && seals[mySeat.id]) || null}
              below={below}
              busy={pinned !== null}
              onBelow={toEnd}
              onTarget={setChosen}
              onBusy={(on) => setPinned(on ? target : null)}
              onSend={isSample ? null : send}
            />
        </Page>
      </PlayThrough>
      {seeingParty && (
        <Dialog label="The party" className="w-dialog" onClose={() => setSeeingParty(false)}>
          <div className="sheet">
            {coming && <GatheringChapter ch={coming} seals={seals} partyList={partyList} readiness={readiness} hrefOf={(id) => path.character(liveCampaignId, id)} />}
            <div className="flex flex-wrap justify-between gap-3">
              <Button look="quiet" onClick={() => setSeeingParty(false)}>
                Close
              </Button>
              {!isSample && mySeat && !isDm && (
                <Button
                  look="quiet"
                  onClick={() => {
                    setSeeingParty(false);
                    setLeaving(true);
                  }}
                >
                  Leave this campaign
                </Button>
              )}
            </div>
          </div>
        </Dialog>
      )}
      {leaving && <LeaveDialog campaignId={liveCampaignId} campaignTitle={title} did={player.did} onClose={() => setLeaving(false)} onDone={onLeft} />}
    </SpeakingAs>
  );
}
