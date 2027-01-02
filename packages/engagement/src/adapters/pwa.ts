import type { AlertKind } from "@bardcast/domain";
import type { EngagementChannel, Notice, NoticeAbout, ReplyNotice } from "../port.js";

export interface PwaChannelOptions {
  /** Where the orchestrator exposes its engagement webhooks/endpoints. */
  apiBaseUrl: string;
  /**
   * Sends a Web Push notification to a player's devices that asked for this kind.
   * `tag` is what it's about: one alert each, however often it's delivered.
   */
  sendPush: (input: { kind: AlertKind; to: string; title: string; body: string; url: string; tag: string }) => Promise<void>;
}

const inCampaign = ({ campaignTitle, title }: Notice) => (title ? `${campaignTitle}: ${title}` : campaignTitle);

/** In UTC: a phone's own time zone isn't known here. */
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

/** What each notice says, and which of a player's alert switches it follows. */
const WORDING: Record<NoticeAbout, { kind: AlertKind; heading: (n: Notice) => string; body: (n: Notice) => string }> = {
  question: { kind: "question", heading: () => "Your DM has a question for you", body: inCampaign },
  place: { kind: "question", heading: (n) => `${n.title ?? "A new place"} is open`, body: (n) => n.campaignTitle },
  episode: { kind: "episode", heading: () => "A new episode is out", body: inCampaign },
  answered: { kind: "answered", heading: () => "Your answers are in", body: inCampaign },
  // `title` is who: everyone in the campaign can hear it anyway.
  reply: { kind: "reply", heading: (n) => `${n.title ?? "Someone"} replied to you`, body: (n) => n.campaignTitle },
  // On the path: one character has put something to another.
  asked: { kind: "reply", heading: (n) => `${n.title ?? "Someone"} is talking to you`, body: (n) => n.campaignTitle },
  // It had gone quiet. Who, and never what they said.
  chat: { kind: "chat", heading: (n) => `${n.title ?? "Someone"} is talking`, body: (n) => n.campaignTitle },
  // Never who told it: someone may be looking over the DM's shoulder.
  secret: { kind: "secret", heading: () => "A player told you a secret", body: (n) => n.campaignTitle },
  // `title` is the character who's new.
  arrived: { kind: "party", heading: (n) => `${n.title ?? "Someone"} just walked in`, body: (n) => n.campaignTitle },
  // `title` is who left, for the DM.
  left: { kind: "party", heading: (n) => `${n.title ?? "A player"} has left`, body: (n) => n.campaignTitle },
  // For them: anything in their own account is still theirs.
  removed: { kind: "party", heading: () => "You're no longer in a campaign", body: (n) => `${n.campaignTitle}. Recordings in your own account are still there.` },
  // `campaignTitle` is the group's name here, and `title` the campaign.
  started: { kind: "party", heading: () => "There's a new campaign to join", body: inCampaign },
  ended: { kind: "party", heading: () => "A campaign has ended", body: (n) => `${n.campaignTitle}. You can still listen to it.` },
  reopened: { kind: "party", heading: () => "A campaign is open again", body: (n) => n.campaignTitle },
  out: { kind: "party", heading: () => "You're no longer in a group", body: (n) => `${n.campaignTitle}. Recordings in your own account are still there.` },
  deleted: {
    kind: "party",
    heading: () => "Your DM has deleted a campaign",
    body: (n) => `${n.campaignTitle}. ${n.until ? `It's gone for good on ${day(n.until)}, unless they bring it back. ` : ""}Until then you can save its chapters.`,
  },
  restored: { kind: "party", heading: () => "Your DM has brought a campaign back", body: (n) => n.campaignTitle },
  // For whoever runs Bardcast.
  failure: { kind: "failure", heading: () => "Something broke in Bardcast", body: (n) => n.title ?? n.campaignTitle },
};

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

  async notify(notice: Notice): Promise<void> {
    const { kind, heading, body } = WORDING[notice.about];
    await Promise.all(
      notice.audience.map((to) => this.opts.sendPush({ kind, to, title: heading(notice), body: body(notice), url: notice.url, tag: notice.ref })),
    );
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
