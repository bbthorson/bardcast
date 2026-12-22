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

export interface DeliverablePrompt {
  /** Bardcast prompt AT-URI (or local id pre-publish). */
  promptRef: string;
  /** The Antiphony prompt the player will reply to. */
  antiphonyPromptUri: AtUri;
  title: string;
  scene?: string;
  /** DIDs of the players this prompt is aimed at. */
  audience: Did[];
}

export interface EpisodeNotice {
  campaignTitle: string;
  title: string;
  /** Where to listen: a path on Bardcast's own origin. */
  url: string;
  /** DIDs of the players in the campaign. */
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

  /** Push a prompt to its audience. Resolves once accepted for delivery. */
  deliverPrompt(prompt: DeliverablePrompt): Promise<void>;

  /** Tell players a chapter is ready to hear. Best effort: a player who can't be reached is skipped. */
  announceEpisode(episode: EpisodeNotice): Promise<void>;

  /**
   * Subscribe to reply notices for this channel. Returns an unsubscribe fn.
   * Implementations may back this with web-push callbacks, a webhook, or polling.
   */
  onReply(handler: (notice: ReplyNotice) => void): () => void;
}
