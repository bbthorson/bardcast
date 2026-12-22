import type { AlertKind } from "@bardcast/domain";
import type { DeliverablePrompt, EngagementChannel, EpisodeNotice, PlaceNotice, ReplyNotice, SecretNotice } from "../port.js";

export interface PwaChannelOptions {
  /** Where the orchestrator exposes its engagement webhooks/endpoints. */
  apiBaseUrl: string;
  /**
   * Sends a Web Push notification to a player's devices that asked for this kind.
   * `tag` is what it's about: one alert each, however often it's delivered.
   */
  sendPush: (input: { kind: AlertKind; to: string; title: string; body: string; url: string; tag: string }) => Promise<void>;
}

/**
 * PWA engagement channel — the live-ish first surface. Delivers a prompt by
 * sending a Web Push notification deep-linking into the player PWA, where the
 * player records a reply (which posts to Antiphony). Reply notices arrive via
 * the orchestrator's webhook, surfaced through `emit`.
 *
 * TODO(bardcast): route the orchestrator's Antiphony reply webhook into `emit`.
 */
export class PwaEngagementChannel implements EngagementChannel {
  readonly kind = "pwa";
  private handlers = new Set<(n: ReplyNotice) => void>();

  constructor(private readonly opts: PwaChannelOptions) {}

  async deliverPrompt({ promptRef, campaignTitle, title, isPrivate, url, audience }: DeliverablePrompt): Promise<void> {
    const body = isPrivate ? campaignTitle : `${campaignTitle}: ${title}`;
    await Promise.all(audience.map((to) => this.opts.sendPush({ kind: "question", to, title: "Your DM has a question for you", body, url, tag: promptRef })));
  }

  async announceEpisode({ campaignTitle, title, url, audience }: EpisodeNotice): Promise<void> {
    await Promise.all(audience.map((to) => this.opts.sendPush({ kind: "episode", to, title: "A new episode is out", body: `${campaignTitle}: ${title}`, url, tag: url })));
  }

  async announcePlace({ placeRef, campaignTitle, name, url, audience }: PlaceNotice): Promise<void> {
    await Promise.all(audience.map((to) => this.opts.sendPush({ kind: "question", to, title: `${name} is open`, body: campaignTitle, url, tag: placeRef })));
  }

  async announceSecret({ secretRef, campaignTitle, url, dm }: SecretNotice): Promise<void> {
    await this.opts.sendPush({ kind: "secret", to: dm, title: "A player told you a secret", body: campaignTitle, url, tag: secretRef });
  }

  onReply(handler: (notice: ReplyNotice) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  /** Called by the orchestrator's reply webhook. */
  emit(notice: ReplyNotice): void {
    for (const h of this.handlers) h(notice);
  }
}
