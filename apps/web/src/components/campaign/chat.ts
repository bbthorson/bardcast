import type { ChatNote, ChatPage, ChatPost } from "@bardcast/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchChat } from "../../api.js";

export interface Chat {
  /** They're on the path, by the newest page. */
  path: ChatPage["path"];
  /** Null until it has loaded once. */
  posts: ChatPost[] | null;
  /** It couldn't be loaded, and there's nothing to show instead. */
  failed: boolean;
  /** Fetch the page before these, if there is one. */
  earlier: (() => Promise<void>) | undefined;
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
  if (!had || !older || !had.posts.some((p) => p.at >= older)) return newest;
  const before = had.posts.filter((p) => p.at < older);
  if (before.length === 0) return newest;
  return { posts: [...before, ...newest.posts], ...(had.older ? { older: had.older } : {}), ...(newest.path ? { path: newest.path } : {}) };
}

/** The page before put in front of these. */
const withEarlier = ({ older: _, ...page }: ChatPage, before: ChatPage): ChatPage => ({ ...page, posts: [...before.posts, ...page.posts], ...(before.older ? { older: before.older } : {}) });

/** A campaign's chat, looked at again whenever `version` goes up. Null for the sample campaign, which has nowhere to ask. */
export function useChat(campaignId: string | null, version: number): Chat {
  const [page, setPage] = useState<ChatPage | null>(null);
  const [failed, setFailed] = useState(false);
  const pages = useRef(1);

  useEffect(() => {
    if (!campaignId) return;
    let cancelled = false;
    fetchChat(campaignId).then(
      (newest) => {
        if (cancelled) return;
        setPage((had) => joinPages(had, newest));
        setFailed(false);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [campaignId, version]);

  const older = page?.older;
  const earlier = useCallback(async () => {
    if (!campaignId || !older) return;
    const before = await fetchChat(campaignId, older);
    pages.current += 1;
    setPage((had) => (had?.older === older ? withEarlier(had, before) : had));
  }, [campaignId, older]);

  const renew = useCallback(async () => {
    if (!campaignId) return [];
    let all = await fetchChat(campaignId);
    for (let n = 1; n < pages.current && all.older; n++) all = withEarlier(all, await fetchChat(campaignId, all.older));
    setPage(all);
    return all.posts;
  }, [campaignId]);

  return { posts: page?.posts ?? null, path: page?.path, failed: failed && !page, earlier: older ? earlier : undefined, renew };
}

/** Everything there is to play, in the order it was said. */
export const notesIn = (posts: readonly ChatPost[]): ChatNote[] => posts.flatMap((p) => (p.note?.audioUrl ? [p.note] : []));
