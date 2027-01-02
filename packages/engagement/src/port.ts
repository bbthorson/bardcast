import type { AtUri, Did } from "@bardcast/domain";

/**
 * EngagementChannel — the seam between Bardcast and wherever the players
 * actually are. The orchestrator hands a prompt to a channel; the channel is
 * responsible for getting it in front of the right players and signalling when
 * replies arrive. The decision "PWA vs Bluesky communities" is a choice of
 * adapter, not a change to the loop.
 *
 * The audio reply payload itself always lives in Antiphony; a channel deals
 * in delivery + notification, and returns Antiphony reply AT-URIs.
 */

/** Something worth telling people about. */
export type NoticeAbout = "question" | "answered" | "reply" | "asked" | "chat" | "place" | "episode" | "secret" | "arrived" | "left" | "removed" | "started" | "ended" | "reopened" | "out" | "deleted" | "restored" | "failure";

export interface Notice {
  about: NoticeAbout;
  /** Identifies the thing itself: telling people about it again replaces the first notice. */
  ref: string;
  campaignTitle: string;
  /**
   * The question, the place's name or the episode's title. Left out when it
   * mustn't show on a lock screen: a question only the DM hears the answer to,
   * or whose secret it is.
   */
  title?: string;
  /** For `deleted`: when it goes for good, an ISO time. */
  until?: string;
  /** Where to go: a path on Bardcast's own origin. */
  url: string;
  /** DIDs of the people it's for. */
  audience: Did[];
}

export interface ReplyNotice {
  promptRef: string;
  antiphonyReplyUri: AtUri;
  player: Did;
  receivedAt: string;
}

export interface EngagementChannel {
  /** Stable identifier for the adapter, e.g. "pwa" | "bluesky". */
  readonly kind: string;

  /** Tell people about something. Best effort: anyone who can't be reached is skipped. */
  notify(notice: Notice): Promise<void>;

  /**
   * Subscribe to reply notices for this channel. Returns an unsubscribe fn.
   * Implementations may back this with web-push callbacks, a webhook, or polling.
   */
  onReply(handler: (notice: ReplyNotice) => void): () => void;
}
