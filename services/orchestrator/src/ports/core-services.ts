import type { EngagementChannel } from "@bardcast/engagement";
import type { AntiphonyEvents } from "./antiphony-events.js";
import type { AudioRenderer } from "./audio-renderer.js";
import type { AudioStorage } from "./audio-storage.js";
import type { DecisionModel } from "./decision-model.js";
import type { IdentityProvider } from "./identity-provider.js";
import type { Live } from "./live.js";
import type { NarrativeWriter } from "./narrative-writer.js";
import type { Store } from "./store.js";
import type { VoiceCloner } from "./voice-cloner.js";
import type { AntiphonyGateway } from "./antiphony-gateway.js";
import type { ServiceAuthVerifier } from "./service-auth.js";
import type { RpgActorReader } from "./rpg-actor-reader.js";
import type { RpgActorWriter } from "./rpg-actor-writer.js";
import type { GroupHostGateway } from "./group-host.js";
import type { PlayerRepo } from "./player-repo.js";
import type { CampaignSpaces } from "./campaign-space.js";
import type { SpacePolicies } from "./space-policies.js";
import type { PlayerSpace, SpaceRecordings } from "./player-space.js";

/**
 * Bardcast as the managing app of its spaces: the DID it manages them under,
 * and how it checks a space host's service auth. Absent until `BARDCAST_DID` is
 * configured; `com.atproto.managedspace.checkAccess` answers
 * `MethodNotImplemented` without it.
 */
export interface ManagingApp {
  /** Bardcast's DID: the authority of every space it makes today. */
  appDid: `did:${string}`;
  serviceAuth: ServiceAuthVerifier;
  /** Returns Bardcast's `did:web` document served at `/.well-known/did.json`. */
  getDidDocument?: () => Promise<Record<string, unknown>>;
}

/**
 * The composition root's binding: every port the use-cases need, in one bag.
 * Mirrors Antiphony's `CoreServices` pattern. Built in adapters/index.ts;
 * swap any field for a real implementation without touching a use-case.
 */
export interface CoreServices {
  store: Store;
  antiphony: AntiphonyGateway;
  narrative: NarrativeWriter;
  voice: VoiceCloner;
  audio: AudioRenderer;
  audioStorage?: AudioStorage;
  identity: IdentityProvider;
  decisions: DecisionModel;
  engagement: EngagementChannel;
  rpgActor?: RpgActorReader;
  rpgActorWriter?: RpgActorWriter;
  groupHost?: GroupHostGateway;
  /** Players' own accounts. Absent without real sign-in, and then characters stay with Bardcast. */
  playerRepo?: PlayerRepo;
  /** Players' private spaces in their own accounts. Absent without real sign-in, and then their recordings stay with Antiphony. */
  ownSpace?: { account: PlayerSpace; antiphony: SpaceRecordings };
  /** Campaigns' spaces in their DMs' accounts. Absent without real sign-in, or a key to come in with, and then answers stay with Antiphony. */
  campaignSpaces?: CampaignSpaces;
  /** Who may use those, kept at Bouncer. Absent without `BOUNCER_DID`, and then their hosts ask Bardcast itself (`managingApp`). */
  spacePolicies?: SpacePolicies;
  /** Alerts on players' devices. Absent without a `VAPID_PRIVATE_KEY`, and then nobody is offered them. */
  alerts?: { publicKey(): string; accepts(endpoint: string): boolean };
  /** DIDs of whoever runs Bardcast: told when something fails, and nobody else is. */
  operators?: Array<`did:${string}`>;
  /** Only operators, and whoever they've added, may host (use-cases/hosts.ts). Wherever sign-in is real. */
  hostsByInvitation?: boolean;
  /** Taking turns, and telling whoever's watching. Absent off Workers, and then the app only checks back. */
  live?: Live;
  /** Antiphony telling us things. Absent without a DID and key of our own for it to know us by, and then we ask it. */
  antiphonyEvents?: AntiphonyEvents;
  clock: () => Date;
  managingApp?: ManagingApp;
}
