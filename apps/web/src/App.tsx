import { Page, shell } from "@bardcast/app-kit";
import { voiceHues } from "@bardcast/brand";
import type { Player } from "@bardcast/domain";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { stopAlertsForSignOut, useAlerts } from "./alerts.js";
import { fetchMyCharacters, markHeardApi } from "./api.js";
import { arrivalFor, lastCampaignOf, rememberCampaign } from "./arrival.js";
import { Backdrop, type Camper } from "./components/Backdrop.js";
import { SideMenu } from "./components/SideMenu.js";
import { TopBar } from "./components/TopBar.js";
import { creations } from "./creations.js";
import { campaign, characters, party } from "./fixtures/gawain.js";
import { useRouter } from "./router.js";
import { path, placeOf } from "./routes.js";
import { CampaignProgress } from "./screens/CampaignProgress.js";
import { CharacterSheet } from "./screens/CharacterSheet.js";
import { CreateCampaign } from "./screens/CreateCampaign.js";
import { Gate } from "./screens/Gate.js";
import { JoinInvite } from "./screens/JoinInvite.js";
import { Landing } from "./screens/Landing.js";
import { LoginDialog } from "./screens/LoginDialog.js";
import { SessionZero } from "./screens/SessionZero.js";
import { answeredNotes, UpNext, upNextActions } from "./screens/UpNext.js";
import { VoiceClone } from "./screens/VoiceClone.js";
import { You } from "./screens/You.js";
import { YourData } from "./screens/YourData.js";
import { playerSeal, useMySeal } from "./seal.js";
import { useSession } from "./session.js";
import { cameThroughSmoke, clearSmoke, LONGEST_WAIT_MS } from "./smoke.js";
import { useTables, type Table } from "./tables.js";
import { styles } from "./ui.js";
import { useVoiceClone } from "./voice.js";

const DmConsole = lazy(() => import("./dm/DmConsole.js"));

/** Away for longer than this, and there may be something new. */
const REFRESH_AFTER_MS = 5 * 60 * 1000;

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
  // Someone who came to host a campaign goes straight to making one.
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
      <main style={{ ...shell, justifyContent: "center", alignItems: "center" }}>
        <p style={styles.muted}>Loading…</p>
      </main>
    );
  }

  if (!session.player) {
    const place = placeOf(router.path);
    const shared = new URLSearchParams(window.location.search);
    return (
      <main style={shell} onClick={router.follow}>
        {place.at === "data" ? (
          <YourData signedIn={false} onBack={router.back} onOpenLogin={() => openLogin()} />
        ) : place.at === "join" ? (
          <Gate to="invite" onOpenLogin={() => openLogin()} />
        ) : place.at === "campaign" || place.at === "character" ? (
          <Gate to={shared.has("question") ? "question" : shared.has("episode") ? "episode" : "campaign"} onOpenLogin={() => openLogin()} />
        ) : (
          // The landing page brings its own bar: logo, the travelling candle, and Sign in.
          <Landing onOpenLogin={() => openLogin()} onHost={() => openLogin(true)} />
        )}
        {loginOpen && (
          <LoginDialog
            title={running ? "Sign in to host a campaign" : undefined}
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
  const place = placeOf(router.path);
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
  const actions = upNextActions(player, tables, sent, heard, voice.loading || voice.loadFailed ? "unknown" : voice.profile);
  const pending = loading ? 0 : actions.length;
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const query = new URLSearchParams(window.location.search);

  const signOut = async () => {
    navigate(path.home);
    await stopAlertsForSignOut();
    session.signOut();
  };

  const campaignId = place.at === "campaign" || place.at === "character" ? place.campaignId : undefined;
  const known = tables.some((t) => t.id === campaignId);
  useEffect(() => {
    if (place.at === "campaign" && campaignId && known) rememberCampaign(player.did, campaignId);
  }, [place.at, campaignId, known, player.did]);

  // Whoever is in the campaign that needs you, or else the last one you joined, looking as they do on its page.
  const campOf = tables.find((t) => t.id === actions.find((a) => a.campaignId)?.campaignId) ?? tables[0];
  const camp = useMemo(
    (): Camper[] => Object.keys(campOf?.names ?? {}).map((id, i) => ({ id, look: i, hue: voiceHues[i % voiceHues.length]!, isMe: id === campOf?.myCharacterId })),
    [campOf],
  );

  /** The page itself, whatever the address leads to. */
  const page = () => {
    switch (place.at) {
      case "creation":
        return (
          <SessionZero
            key={place.creationId}
            did={player.did}
            id={place.creationId}
            hue={35}
            voice={voice}
            inviteCode={query.get("invite") ?? undefined}
            onBack={() => navigate(path.you)}
            onStartedOver={(id) => navigate(path.creation(id, query.get("invite") ?? undefined))}
            onSeated={(id) => {
              reloadTables();
              navigate(path.campaign(id));
            }}
          />
        );
      case "character": {
        // The Sir Gawain fixture fills gaps only for the sample table, never for a real campaign.
        const sample = place.campaignId === campaign.id;
        // The same colour they have on the campaign page, which goes by place in the party.
        const seatAt = Object.keys(tables.find((t) => t.id === place.campaignId)?.names ?? {}).indexOf(place.characterId);
        const tableHue = seatAt >= 0 ? voiceHues[seatAt % voiceHues.length] : undefined;
        return (
          <CharacterSheet
            key={`${place.campaignId}/${place.characterId}`}
            characterId={place.characterId}
            campaignId={place.campaignId}
            character={sample ? characters[place.characterId] : undefined}
            hue={sample ? party.find((p) => p.id === place.characterId)?.hue : tableHue}
            chapterLabel={sample ? `Sir Gawain · Ch. ${campaign.currentChapter}` : undefined}
            onBack={back}
          />
        );
      }
      case "campaign":
        return (
          <CampaignProgress
            key={place.campaignId}
            campaignId={place.campaignId}
            player={player}
            sent={sent}
            onAnswered={onAnswered}
            mySeal={mySeal}
            heard={heard.get(place.campaignId) ?? 0}
            onHeard={onHeard}
            episode={Number(query.get("episode")) || undefined}
            question={query.get("question") ?? undefined}
          />
        );
      case "dm":
        return (
          <Suspense fallback={<Page width="console"><p style={styles.muted}>Loading…</p></Page>}>
            <DmConsole did={player.did} campaign={query.get("campaign")} tables={tables} loading={loading} failed={tablesFailed} onRetry={reloadTables} onLeave={reloadTables} />
          </Suspense>
        );
      case "create":
        return <CreateCampaign player={player} onBack={back} onCreated={reloadTables} />;
      case "join":
        return (
          <JoinInvite
            player={player}
            initialCode={query.get("code") ?? undefined}
            onBack={back}
            onMakeNew={async (code) => navigate(path.creation((await creations.start(player.did)).id, code))}
            onJoined={(id) => {
              reloadTables();
              navigate(path.campaign(id));
            }}
          />
        );
      case "data":
        return <YourData signedIn onBack={back} />;
      case "voice":
        return <VoiceClone {...voice} onBack={back} />;
      case "you":
        return (
          <You
            player={player}
            tables={tables}
            tablesFailed={tablesFailed}
            onRetryTables={reloadTables}
            voice={voice}
            mySeal={mySeal}
            alerts={alerts}
            simulated={session.simulated}
            onStarted={(id) => navigate(path.creation(id))}
            onSignOut={() => void signOut()}
          />
        );
      case "home":
        return (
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
          />
        );
    }
  };

  return (
    <main style={shell} onClick={router.follow}>
      {/* The walk to the tavern brings its own woods. */}
      {place.at !== "creation" && <Backdrop camp={place.at === "home" ? camp : undefined} />}
      <TopBar
        wide={place.at === "dm"}
        // Someone on the walk to the tavern has one thing to do, and they're doing it.
        pending={place.at === "creation" ? 0 : pending}
        youSeal={youSeal}
        // Your characters, voice and settings live behind your seal.
        onYou={place.at === "you" || place.at === "voice" || place.at === "data"}
        onMenu={() => setMenuOpen(true)}
        note={
          session.simulated && (
            <span style={styles.meta} title="No orchestrator reachable — signed in with a local stand-in session.">
              demo session
            </span>
          )
        }
      />

      {page()}

      {menuOpen && (
        <SideMenu
          onClose={closeMenu}
          tables={tables}
          loading={loading}
          failed={tablesFailed}
          onRetry={reloadTables}
          pending={pending}
          waiting={new Set(actions.flatMap((a) => (a.campaignId ? [a.campaignId] : [])))}
          here={place.at === "home" ? "home" : campaignId}
        />
      )}
    </main>
  );
}
