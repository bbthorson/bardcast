import type { ChatNote, ChatPage, ChatPost } from "@bardcast/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchChat, fetchTalk } from "../../api.js";

export interface Chat {
  /** They're on the path, by the newest page. */
  path: ChatPage["path"];
  /** Null until it has loaded once. */
  posts: ChatPost[] | null;
  /** It couldn't be loaded, and there's nothing to show instead. */
  failed: boolean;
  /** Fetch the page before these, if there is one. */
  earlier: (() => Promise<void>) | undefined;
  /** Posts whose every reply is here, not only the latest. */
  whole: ReadonlySet<string>;
  openThread: (key: string) => Promise<void>;
  /** Fetch everything that's on the screen again. Links to recordings expire, and only the newest page is kept fresh. */
  renew: () => Promise<ChatPost[]>;
}

/**
 * What's new put with what's already here. The newest page replaces the posts
 * it covers, and the ones before it stay. If it doesn't reach back to them,
 * something in between is missing, so it starts afresh.
 */
export function joinPages(had: ChatPage | null, newest: ChatPage): ChatPage {
  const { older } = newest;
  if (!had || !older || !had.posts.some((p) => p.kind !== "table" && p.at >= older)) return newest;
  const before = had.posts.filter((p) => p.kind !== "table" && p.at < older);
  if (before.length === 0) return newest;
  return { posts: [...before, ...newest.posts], ...(had.older ? { older: had.older } : {}), ...(newest.path ? { path: newest.path } : {}) };
}

/** The page before put in front of these. */
const withEarlier = ({ older: _, ...page }: ChatPage, before: ChatPage): ChatPage => ({ ...page, posts: [...before.posts, ...page.posts], ...(before.older ? { older: before.older } : {}) });

/** Put whole threads where only the latest replies were. */
function withThreads(posts: ChatPost[], threads: ReadonlyMap<string, ChatNote[]>): ChatPost[] {
  return posts.map((p) => {
    const all = threads.get(p.key);
    return all && p.replies ? { ...p, replies: { count: all.length, latest: all } } : p;
  });
}

/** A campaign's chat, looked at again whenever `version` goes up. Null for the sample campaign, which has nowhere to ask. */
export function useChat(campaignId: string | null, version: number): Chat {
  const [page, setPage] = useState<ChatPage | null>(null);
  const [threads, setThreads] = useState<ReadonlyMap<string, ChatNote[]>>(new Map());
  const [failed, setFailed] = useState(false);
  const pages = useRef(1);
  const opened = useRef(new Set<string>());

  const again = useCallback(async () => {
    const found = await Promise.all([...opened.current].map(async (key) => [key, await fetchTalk(campaignId!, key)] as const));
    return new Map(found);
  }, [campaignId]);

  useEffect(() => {
    if (!campaignId) return;
    let cancelled = false;
    Promise.all([fetchChat(campaignId), again()]).then(
      ([newest, talk]) => {
        if (cancelled) return;
        setPage((had) => joinPages(had, newest));
        setThreads((had) => new Map([...had, ...talk]));
        setFailed(false);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [campaignId, version, again]);

  const older = page?.older;
  const earlier = useCallback(async () => {
    if (!campaignId || !older) return;
    const before = await fetchChat(campaignId, older);
    pages.current += 1;
    setPage((had) => (had?.older === older ? withEarlier(had, before) : had));
  }, [campaignId, older]);

  const openThread = useCallback(
    async (key: string) => {
      const all = await fetchTalk(campaignId!, key);
      opened.current.add(key);
      setThreads((had) => new Map(had).set(key, all));
    },
    [campaignId],
  );

  const renew = useCallback(async () => {
    if (!campaignId) return [];
    const [fresh, talk] = await Promise.all([
      (async () => {
        let all = await fetchChat(campaignId);
        for (let n = 1; n < pages.current && all.older; n++) {
          const before = await fetchChat(campaignId, all.older);
          all = withEarlier(all, before);
        }
        return all;
      })(),
      again(),
    ]);
    setPage(fresh);
    setThreads(talk);
    return withThreads(fresh.posts, talk);
  }, [campaignId, again]);

  const posts = useMemo(() => page && withThreads(page.posts, threads), [page, threads]);
  const whole = useMemo(() => new Set(threads.keys()), [threads]);
  return {
    posts,
    path: page?.path,
    failed: failed && !page,
    earlier: older ? earlier : undefined,
    whole,
    openThread,
    renew,
  };
}

/** Everything there is to play, in the order it's shown. */
export const notesIn = (posts: readonly ChatPost[]): ChatNote[] => posts.flatMap((p) => [...(p.note ? [p.note] : []), ...(p.replies?.latest ?? [])]).filter((n) => n.audioUrl);
