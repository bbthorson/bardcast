import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { voiceHues } from "@bardcast/brand";
import { useSession } from "./session.js";
import { useRouter } from "./router.js";
import { useVoiceClone } from "./voice.js";
import { styles } from "./ui.js";
import { SideMenu } from "./components/SideMenu.js";
import { TopBar } from "./components/TopBar.js";
import { stopAlertsForSignOut, useAlerts } from "./alerts.js";
import { markHeardApi } from "./api.js";
import { playerSeal, useMySeal } from "./seal.js";
import { useTables, type Table } from "./tables.js";
import { arrivalFor, lastCampaignOf, rememberCampaign } from "./arrival.js";
import { cameThroughSmoke, clearSmoke, LONGEST_WAIT_MS } from "./smoke.js";
import { Landing } from "./screens/Landing.js";
import { InvitedGate } from "./screens/InvitedGate.js";
import { SharedGate } from "./screens/SharedGate.js";
import { LoginDialog } from "./screens/LoginDialog.js";
import { UpNext, answeredNotes, upNextActions } from "./screens/UpNext.js";
import { You } from "./screens/You.js";
import { CreateCampaign } from "./screens/CreateCampaign.js";
import { JoinInvite } from "./screens/JoinInvite.js";
import { VoiceClone } from "./screens/VoiceClone.js";
import { YourData } from "./screens/YourData.js";
import { CampaignProgress } from "./screens/CampaignProgress.js";
import { CharacterSheet } from "./screens/CharacterSheet.js";
import { Backdrop, type Camper } from "./components/Backdrop.js";
import { SessionZero } from "./screens/SessionZero.js";
import { creations, type CreationView } from "./creations.js";
import {
  fetchMyCharacters,
  fetchMyRpgActor,
  importRpgActorApi,
  syncToRpgActorApi,
  type MyCharacter,
  type RpgActorLookupResponse,
} from "./api.js";
import { campaignPath, type Player, type SrdClass } from "@bardcast/domain";
import { campaign, characters, party } from "./fixtures/gawain.js";

const DmConsole = lazy(() => import("./dm/DmConsole.js"));

/** Routes for the signed-in views. Home ("/") is Up next. */
const path = {
  home: "/",
  /** Home, with the menu open on their campaigns: there's no page of them. */
  campaigns: "/campaigns",
  you: "/you",
  create: "/campaigns/new",
  join: "/join",
  joinWith: (code: string) => `/join?code=${encodeURIComponent(code)}`,
  voice: "/voice",
  /** Public: what lives in your account vs the campaign's space. Reachable signed in or out. */
  data: "/your-data",
  campaign: (id: string = campaign.id, episode?: number) => campaignPath(id, episode ? { episode } : {}),
  character: (campaignId: string, id: string) =>
    `/campaigns/${encodeURIComponent(campaignId)}/characters/${encodeURIComponent(id)}`,
  /** Session zero for one character, made or being made. */
  creation: (id: string, invite?: string) =>
    `/characters/${encodeURIComponent(id)}${invite ? `?invite=${encodeURIComponent(invite)}` : ""}`,
} as const;

// Segments are URI-encoded: a character joined by invite is keyed by its player's DID (did:plc:…).
const CAMPAIGN_ROUTE = /^\/campaigns\/([^/]+)$/;
const CHARACTER_ROUTE = /^\/campaigns\/([^/]+)\/characters\/([^/]+)$/;
/** The DM console, for whichever campaign `?campaign=` names. */
const DM_ROUTE = /^\/dm\/?$/;
const CREATION_ROUTE = /^\/characters\/([^/]+)$/;

/** Away for longer than this, and there may be something new. */
const REFRESH_AFTER_MS = 5 * 60 * 1000;

/** Your characters, voice and settings live behind your seal. */
const isYours = (p: string) => p === path.you || p === path.voice || p === path.data;

function segment(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * The web front door. Views are URL-driven (see router.ts) so the browser
 * back/forward buttons work and a refresh keeps your place. Logged out shows the
 * public landing page, which carries its own bottom bar with a "Sign in" button
 * that opens a dialog; logged in, the header is always present and the DID
 * drives everything. Kept client-side so the whole thing is a static Cloudflare
 * build (docs/hosting.md).
 */
export function App() {
  const session = useSession();
  const router = useRouter();
  const [showLogin, setShowLogin] = useState(false);
  // Someone who came to run a game goes straight to making one.
  const [running, setRunning] = useState(false);
  const goal = running ? path.create : undefined;
  const openLogin = (toRun = false) => {
    setRunning(toRun);
    setShowLogin(true);
  };
  // A sign-in that failed at the PDS comes back as ?auth_error=: the dialog
  // opens by itself so the player sees why, until they close it.
  const [errorSeen, setErrorSeen] = useState(false);
  const loginOpen = showLogin || (session.error !== null && !errorSeen);

  // Signed out, there's nothing more to wait for. Signed in, `useArrival` says when.
  const signedOut = !session.initializing && !session.player;
  useEffect(() => {
    if (signedOut) clearSmoke();
  }, [signedOut]);

  // Only the one-time session resolution shows the full-page splash. A sign-in
  // in flight is reflected in the dialog's button instead.
  if (session.initializing) {
    return (
      <main style={{ ...styles.main, justifyContent: "center", alignItems: "center" }}>
        <p style={styles.muted}>Loading…</p>
      </main>
    );
  }

  if (!session.player) {
    const shared = new URLSearchParams(window.location.search);
    return (
      <main style={styles.main}>
        {router.path === path.data ? (
          <YourData signedIn={false} onBack={router.back} onOpenLogin={() => openLogin()} />
        ) : router.path === path.join ? (
          <InvitedGate onOpenLogin={() => openLogin()} />
        ) : CAMPAIGN_ROUTE.test(router.path) && router.path !== path.create ? (
          <SharedGate kind={shared.has("question") ? "question" : shared.has("episode") ? "episode" : "campaign"} onOpenLogin={() => openLogin()} />
        ) : (
          // The landing page brings its own bar: logo, the travelling candle, and Sign in.
          <Landing onOpenLogin={() => openLogin()} onRunGame={() => openLogin(true)} onOpenData={() => router.navigate(path.data)} />
        )}
        {loginOpen && (
          <LoginDialog
            title={running ? "Sign in to start a campaign" : undefined}
            onSignIn={async (handle) => {
              if ((await session.signIn(handle, goal)) === "simulated" && goal) router.navigate(goal);
            }}
            onSignUp={() => session.signUp(goal)}
            error={errorSeen ? null : session.error}
            onClose={() => {
              setShowLogin(false);
              setErrorSeen(true);
            }}
          />
        )}
      </main>
    );
  }

  return <SignedIn session={session} router={router} />;
}

/**
 * After signing in, picks what the smoke clears onto (arrival.ts), then clears
 * it. An ordinary visit stays where its URL says, except that someone with no
 * character and no campaign has nothing at home yet: they join the walk too.
 * Runs once per page load, so home is still there when they ask for it.
 */
function useArrival({
  player,
  simulated,
  here,
  loading,
  failed,
  tables,
  navigate,
}: {
  player: Player;
  simulated: boolean;
  here: string;
  loading: boolean;
  failed: boolean;
  tables: Table[];
  navigate: (to: string) => void;
}) {
  const [arriving, setArriving] = useState(cameThroughSmoke || here === path.home);
  const destination = useRef<Promise<string | null> | null>(null);
  // A link they followed has already brought them where they were going, and with no orchestrator there's nothing to ask.
  const settled = here !== path.home || simulated || failed;

  useEffect(() => {
    if (!arriving) return;
    const timer = window.setTimeout(() => setArriving(false), LONGEST_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [arriving]);

  useEffect(() => {
    if (!arriving) return clearSmoke();
    if (loading && !settled) return;
    let cancelled = false;
    // Asked once, however often this effect runs: working it out can start a character.
    destination.current ??= settled || (!cameThroughSmoke && tables.length > 0) ? Promise.resolve(null) : whereTo(player.did, tables);
    void destination.current
      // Home is always a fine place to be.
      .catch(() => null)
      .then((to) => {
        if (cancelled) return;
        if (to) navigate(to);
        setArriving(false);
      });
    return () => {
      cancelled = true;
    };
  }, [arriving, loading, settled, player.did, tables, navigate]);
}

/** The page to arrive on, or null for home. */
async function whereTo(did: string, tables: Table[]): Promise<string | null> {
  const [made, owned] = await Promise.all([creations.list(did), fetchMyCharacters(did)]);
  const arrival = arrivalFor({
    creations: made,
    hasCharacter: owned.length > 0 || made.some((c) => c.creation.status === "confirmed"),
    campaignIds: tables.map((t) => t.id),
    lastCampaign: lastCampaignOf(did),
    now: Date.now(),
  });
  switch (arrival.to) {
    case "campaign":
      return path.campaign(arrival.id);
    case "creation":
      return path.creation(arrival.id);
    case "new-character":
      return path.creation((await creations.start(did)).id);
    case "home":
      return null;
  }
}

/**
 * Signed-in shell: the menu on the left (Up next, your campaigns), and you on
 * the right. The voice-clone hook and the tables list live here so every page and the
 * VoiceClone screen share one source of truth. The current view is derived
 * from the URL path.
 */
function SignedIn({
  session,
  router,
}: {
  session: ReturnType<typeof useSession>;
  router: ReturnType<typeof useRouter>;
}) {
  const player = session.player!;
  const voice = useVoiceClone(player.did, session.simulated);
  const { navigate, back } = router;
  const { tables, loading, failed: tablesFailed, reload: reloadTables } = useTables(player.did, session.simulated);
  const alerts = useAlerts(player.did, session.simulated, tables.some((t) => t.isDm));
  const mySeal = useMySeal(player.did, session.simulated);
  const youSeal = useMemo(() => playerSeal(player.did, mySeal.imprint, { hue: 35, bars: 36 }), [player.did, mySeal.imprint]);
  // Questions answered since the page loaded, so they're finished at once, whatever the next load says.
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const onAnswered = useCallback(
    (promptUri: string) => {
      setSent((prev) => new Set(prev).add(promptUri));
      reloadTables();
    },
    [reloadTables],
  );
  // Chapters played since the page loaded. If saving one fails it's only new again next time.
  const [heard, setHeard] = useState<ReadonlyMap<string, number>>(new Map());
  const onHeard = useCallback((campaignId: string, chapter: number) => {
    setHeard((prev) => new Map(prev).set(campaignId, Math.max(chapter, prev.get(campaignId) ?? 0)));
    void markHeardApi(campaignId, chapter).catch(() => undefined);
  }, []);
  // Left open or on a Home Screen, the app is never reloaded: look again when someone comes back to it.
  useEffect(() => {
    let left = Date.now();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") left = Date.now();
      else if (Date.now() - left > REFRESH_AFTER_MS) reloadTables();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [reloadTables]);
  useArrival({ player, simulated: session.simulated, here: router.path, loading, failed: tablesFailed, tables, navigate });
  const actions = upNextActions(player, tables, sent, heard, voice.loading || voice.loadFailed ? "unknown" : voice.profile, {
    openCampaign: (id, episode) => navigate(path.campaign(id, episode)),
    voice: () => navigate(path.voice),
  });
  const pending = loading ? 0 : actions.length;
  const [menuOpen, setMenuOpen] = useState(router.path === path.campaigns);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  // Characters made (and being made) in session zero, for the You page.
  const [myCharacters, setMyCharacters] = useState<CreationView[] | null>(null);
  const [ownedCharacters, setOwnedCharacters] = useState<MyCharacter[]>([]);
  const [rpgActor, setRpgActor] = useState<RpgActorLookupResponse | null>(null);
  const [charactersFailed, setCharactersFailed] = useState(false);
  const [charactersAttempt, setCharactersAttempt] = useState(0);
  const [making, setMaking] = useState(false);
  const [makeError, setMakeError] = useState<string | null>(null);
  const [importingRpgActor, setImportingRpgActor] = useState(false);
  const [importRpgActorError, setImportRpgActorError] = useState<string | null>(null);
  const [syncingCharacterId, setSyncingCharacterId] = useState<string | null>(null);
  const [syncedCharacterId, setSyncedCharacterId] = useState<string | null>(null);
  const [syncRpgActorError, setSyncRpgActorError] = useState<string | null>(null);
  useEffect(() => {
    if (router.path !== path.you) return;
    let cancelled = false;
    Promise.all([creations.list(player.did), fetchMyCharacters(player.did)]).then(
      ([made, owned]) => {
        if (cancelled) return;
        setMyCharacters(made);
        setOwnedCharacters(owned);
        setCharactersFailed(false);
      },
      () => {
        if (cancelled) return;
        // Keep whatever was loaded before; a demo session has nothing to load.
        if (session.simulated) setMyCharacters([]);
        else setCharactersFailed(true);
      },
    );
    fetchMyRpgActor(player.did).then(setRpgActor, () => setRpgActor(null));
    return () => {
      cancelled = true;
    };
  }, [router.path, player.did, session.simulated, charactersAttempt]);
  const makeCharacter = useCallback(async () => {
    setMaking(true);
    setMakeError(null);
    try {
      const { id } = await creations.start(player.did);
      navigate(path.creation(id));
    } catch (err) {
      setMakeError(session.simulated ? "Making a character needs the real table, not the demo." : (err as Error).message);
    } finally {
      setMaking(false);
    }
  }, [player.did, navigate, session.simulated]);
  const importRpgActor = useCallback(
    async (params: { displayName: string; class?: SrdClass }) => {
      setImportingRpgActor(true);
      setImportRpgActorError(null);
      try {
        await importRpgActorApi(params, player.did);
        const [updatedChars, updatedCreations] = await Promise.all([
          fetchMyCharacters(player.did),
          creations.list(player.did),
        ]);
        setOwnedCharacters(updatedChars);
        setMyCharacters(updatedCreations);
      } catch (err) {
        setImportRpgActorError(
          session.simulated
            ? "Importing from rpg.actor needs the real table, not the demo."
            : (err as Error).message,
        );
      } finally {
        setImportingRpgActor(false);
      }
    },
    [player.did, session.simulated],
  );
  const syncRpgActor = useCallback(
    async (characterId: string) => {
      setSyncingCharacterId(characterId);
      setSyncRpgActorError(null);
      try {
        await syncToRpgActorApi(characterId, player.did);
        setSyncedCharacterId(characterId);
        fetchMyRpgActor(player.did).then(setRpgActor, () => undefined);
      } catch (err) {
        setSyncRpgActorError(
          session.simulated
            ? "Syncing to rpg.actor needs a real AT Protocol sign-in."
            : (err as Error).message,
        );
      } finally {
        setSyncingCharacterId(null);
      }
    },
    [player.did, session.simulated],
  );

  const query = new URLSearchParams(window.location.search);

  const signOut = async () => {
    navigate(path.home);
    await stopAlertsForSignOut();
    session.signOut();
  };

  // A plain link to somewhere in Bardcast changes the page without loading the app again.
  const followLink = (e: MouseEvent) => {
    const link = e.target instanceof Element ? e.target.closest("a") : null;
    if (!link || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (link.target || link.hasAttribute("download") || link.origin !== window.location.origin || /^\/(api|atproto)\//.test(link.pathname) || link.hash) return;
    e.preventDefault();
    navigate(link.pathname + link.search);
    window.scrollTo({ top: 0 });
  };

  const inConsole = DM_ROUTE.test(router.path);
  const charMatch = CHARACTER_ROUTE.exec(router.path);
  const routeCharCampaignId = segment(charMatch?.[1]);
  const routeCharacterId = segment(charMatch?.[2]);
  // The Sir Gawain fixture fills gaps only for the sample table, never for a real campaign.
  const charIsSample = routeCharCampaignId === campaign.id;

  // The same colour they have on the campaign page, which goes by place in the party.
  const seatAt = Object.keys(tables.find((t) => t.id === routeCharCampaignId)?.names ?? {}).indexOf(routeCharacterId ?? "");
  const tableHue = seatAt >= 0 ? voiceHues[seatAt % voiceHues.length] : undefined;

  const routeCreationId = segment(CREATION_ROUTE.exec(router.path)?.[1]);

  const campMatch = CAMPAIGN_ROUTE.exec(router.path);
  const routeCampaignId = segment(campMatch?.[1]);
  const isCampaignView = routeCampaignId && routeCampaignId !== "new";
  const known = tables.some((t) => t.id === routeCampaignId);
  useEffect(() => {
    if (routeCampaignId && known) rememberCampaign(player.did, routeCampaignId);
  }, [routeCampaignId, known, player.did]);

  // Whoever is in the campaign that needs you, or else the last one you joined, looking as they do on its page.
  const atHome = router.path === path.home || router.path === path.campaigns;
  const campOf = tables.find((t) => t.id === actions.find((a) => a.campaignId)?.campaignId) ?? tables[0];
  const camp = useMemo(
    (): Camper[] => Object.keys(campOf?.names ?? {}).map((id, i) => ({ id, look: i, hue: voiceHues[i % voiceHues.length]!, isMe: id === campOf?.myCharacterId })),
    [campOf],
  );

  return (
    <main style={styles.main} onClick={followLink}>
      {/* The walk to the tavern brings its own woods. */}
      {!routeCreationId && <Backdrop camp={atHome ? camp : undefined} />}
      <TopBar
        wide={inConsole}
        // Someone on the walk to the tavern has one thing to do, and they're doing it.
        pending={routeCreationId ? 0 : pending}
        youSeal={youSeal}
        onYou={isYours(router.path)}
        onMenu={() => setMenuOpen(true)}
        onHome={() => navigate(path.home)}
        onYouPage={() => navigate(path.you)}
        note={
          session.simulated && (
            <span style={styles.meta} title="No orchestrator reachable — signed in with a local stand-in session.">
              demo session
            </span>
          )
        }
      />

      {routeCreationId ? (
        <SessionZero
          key={routeCreationId}
          did={player.did}
          id={routeCreationId}
          hue={35}
          voice={voice}
          inviteCode={query.get("invite") ?? undefined}
          onBack={() => navigate(path.you)}
          onStartedOver={(id) => navigate(path.creation(id, query.get("invite") ?? undefined))}
          onRunGame={() => navigate(path.create)}
          onHome={() => navigate(path.home)}
          onSeated={(campaignId) => {
            reloadTables();
            navigate(path.campaign(campaignId));
          }}
        />
      ) : routeCharacterId ? (
        <CharacterSheet
          key={`${routeCharCampaignId}/${routeCharacterId}`}
          characterId={routeCharacterId}
          campaignId={routeCharCampaignId}
          character={charIsSample ? characters[routeCharacterId] : undefined}
          hue={charIsSample ? party.find((p) => p.id === routeCharacterId)?.hue : tableHue}
          chapterLabel={charIsSample ? `Sir Gawain · Ch. ${campaign.currentChapter}` : undefined}
          onBack={back}
        />
      ) : isCampaignView ? (
        <CampaignProgress
          key={routeCampaignId}
          campaignId={routeCampaignId}
          player={player}
          sent={sent}
          onAnswered={onAnswered}
          mySeal={mySeal}
          heard={heard.get(routeCampaignId) ?? 0}
          onHeard={onHeard}
          episode={Number(query.get("episode")) || undefined}
          question={query.get("question") ?? undefined}
          onOpenCharacter={(id) => navigate(path.character(routeCampaignId, id))}
        />
      ) : inConsole ? (
        <Suspense fallback={<p style={{ ...styles.page, ...styles.muted }}>Loading…</p>}>
          <DmConsole did={player.did} campaign={query.get("campaign")} tables={tables} loading={loading} failed={tablesFailed} onRetry={reloadTables} onLeave={reloadTables} />
        </Suspense>
      ) : router.path === path.create ? (
        <CreateCampaign
          player={player}
          onBack={back}
          onCreated={reloadTables}
          onOpenCampaign={(id) => navigate(path.campaign(id))}
        />
      ) : router.path === path.join ? (
        <JoinInvite
          player={player}
          initialCode={query.get("code") ?? undefined}
          onBack={back}
          onMakeNew={async (code) => {
            const { id } = await creations.start(player.did);
            navigate(path.creation(id, code));
          }}
          onOpenCampaign={(id) => {
            reloadTables();
            navigate(path.campaign(id));
          }}
        />
      ) : router.path === path.data ? (
        <YourData signedIn onBack={back} onOpenLogin={() => undefined} />
      ) : router.path === path.voice ? (
        <VoiceClone {...voice} onBack={back} />
      ) : router.path === path.you ? (
        <You
          player={player}
          tables={tables}
          voice={voice.profile}
          mySeal={mySeal}
          alerts={alerts}
          simulated={session.simulated}
          characters={myCharacters}
          charactersFailed={charactersFailed}
          onRetryCharacters={() => setCharactersAttempt((n) => n + 1)}
          tablesFailed={tablesFailed}
          onRetryTables={reloadTables}
          voiceFailed={voice.loadFailed}
          ownedCharacters={ownedCharacters}
          rpgActor={rpgActor}
          making={making}
          makeError={makeError}
          importingRpgActor={importingRpgActor}
          importRpgActorError={importRpgActorError}
          syncingCharacterId={syncingCharacterId}
          syncedCharacterId={syncedCharacterId}
          syncRpgActorError={syncRpgActorError}
          onMakeCharacter={makeCharacter}
          onImportRpgActor={importRpgActor}
          onSyncRpgActor={syncRpgActor}
          onOpenCreation={(id) => navigate(path.creation(id))}
          onOpenCharacter={(campId, characterId) => navigate(path.character(campId, characterId ?? player.did))}
          onManageVoice={() => navigate(path.voice)}
          onOpenData={() => navigate(path.data)}
          onSignOut={() => void signOut()}
        />
      ) : (
        <UpNext
          player={player}
          actions={actions}
          answered={answeredNotes(player, tables, sent)}
          alerts={alerts}
          loading={loading || voice.loading}
          failed={tablesFailed || voice.loadFailed || tables.some((t) => t.partial)}
          onRetry={() => {
            reloadTables();
            voice.reload();
          }}
          hasTables={tables.length > 0}
          onCreate={() => navigate(path.create)}
          onJoin={() => navigate(path.join)}
        />
      )}

      <SideMenu
        open={menuOpen}
        onClose={closeMenu}
        tables={tables}
        loading={loading}
        failed={tablesFailed}
        onRetry={reloadTables}
        pending={pending}
        waiting={new Set(actions.flatMap((a) => (a.campaignId ? [a.campaignId] : [])))}
        here={router.path === path.home || router.path === path.campaigns ? "home" : isCampaignView ? routeCampaignId : routeCharCampaignId}
        onHome={() => navigate(path.home)}
        onOpenCampaign={(id) => navigate(path.campaign(id))}
        onCreate={() => navigate(path.create)}
        onJoin={() => navigate(path.join)}
      />
    </main>
  );
}
