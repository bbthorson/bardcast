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
  campaignTitle: string;
  title: string;
  scene?: string;
  /** Only the DM hears the answers, so the question itself is kept off lock screens too. */
  isPrivate: boolean;
  /** Where to answer it: a path on Bardcast's own origin. */
  url: string;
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

export interface PlaceNotice {
  /** Identifies the place, so opening it again replaces the alert rather than adding one. */
  placeRef: string;
  campaignTitle: string;
  /** What the DM calls it: "The Lantern". */
  name: string;
  /** Where to go in: a path on Bardcast's own origin. */
  url: string;
  /** DIDs of the players with something to do there. */
  audience: Did[];
}

export interface SecretNotice {
  /** Identifies the secret, so each one rings. */
  secretRef: string;
  campaignTitle: string;
  /** Where to hear it: a path on Bardcast's own origin. */
  url: string;
  dm: Did;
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

  /** Tell players a place is open: one alert, however many things there are to do in it. */
  announcePlace(place: PlaceNotice): Promise<void>;

  /** Tell a DM a player told them a secret, without saying who: someone may be looking over their shoulder. */
  announceSecret(secret: SecretNotice): Promise<void>;

  /**
   * Subscribe to reply notices for this channel. Returns an unsubscribe fn.
   * Implementations may back this with web-push callbacks, a webhook, or polling.
   */
  onReply(handler: (notice: ReplyNotice) => void): () => void;
}
