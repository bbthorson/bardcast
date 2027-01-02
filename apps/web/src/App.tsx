import { Page, shell, SpeakingAs } from "@bardcast/app-kit";
import { voiceHues } from "@bardcast/brand";
import { FIRST_LAND, OpenerId, type Player } from "@bardcast/domain";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { stopAlertsForSignOut, useAlerts } from "./alerts.js";
import { fetchMyCharacters, markHeardApi, type Joined } from "./api.js";
import { arrivalFor } from "./arrival.js";
import { Backdrop } from "./components/Backdrop.js";
import { SideMenu } from "./components/SideMenu.js";
import { YouMenu } from "./components/YouMenu.js";
import { TopBar } from "./components/TopBar.js";
import { creations } from "./creations.js";
import { firstAnswer } from "./firstAnswer.js";
import { campaign, characters, party } from "./fixtures/gawain.js";
import { InLand } from "./lands/look.js";
import { WatchCampaign } from "./live.js";
import { useRouter } from "./router.js";
import { path, placeOf, type Place } from "./routes.js";
import { CampaignProgress } from "./screens/CampaignProgress.js";
import { Campaigns } from "./screens/Campaigns.js";
import { Characters } from "./screens/Characters.js";
import { CharacterSheet } from "./screens/CharacterSheet.js";
import { CreateCampaign } from "./screens/CreateCampaign.js";
import { Friends } from "./screens/Friends.js";
import { Gate } from "./screens/Gate.js";
import { Group } from "./screens/Group.js";
import { answeredNotes, Home, upNextActions } from "./screens/Home.js";
import { JoinInvite } from "./screens/JoinInvite.js";
import { Landing } from "./screens/Landing.js";
import { LoginDialog } from "./screens/LoginDialog.js";
import { Mist } from "./screens/Mist.js";
import { SessionZero } from "./screens/SessionZero.js";
import { VoiceClone } from "./screens/VoiceClone.js";
import { StartGroup } from "./screens/StartGroup.js";
import { You } from "./screens/You.js";
import { YourData } from "./screens/YourData.js";
import { playerSeal, unpressed, useMySeal } from "./seal.js";
import { useSession } from "./session.js";
import { cameThroughSmoke, clearSmoke, LONGEST_WAIT_MS } from "./smoke.js";
import { useTables } from "./tables.js";
import { MayHost } from "./hosting.js";
import { useVoiceClone, voiceStanding } from "./voice.js";

const DmConsole = lazy(() => import("./dm/DmConsole.js"));

/** What somebody's signing in for, and where to go after if it isn't back here. */
interface Purpose {
  goal?: string;
  title?: string;
  note?: string;
}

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
  // What they're signing in for, when it isn't only to come in.
  const [purpose, setPurpose] = useState<Purpose>();
  const openLogin = (to?: Purpose) => {
    setPurpose(to);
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

  // Back at the fire, whatever they said in the mist is gone. Not if signing in is what brought them here.
  const turnedBack = signedOut && router.path === path.home && !session.error && !cameThroughSmoke;
  useEffect(() => {
    if (turnedBack) void firstAnswer.drop();
  }, [turnedBack]);

  // Only the one-time session resolution shows the full-page splash. A sign-in
  // in flight is reflected in the dialog's button instead.
  if (session.initializing) {
    return (
      <main className={`items-center justify-center ${shell}`}>
        <p className="type-muted">Loading…</p>
      </main>
    );
  }

  if (!session.player) {
    const place = placeOf(router.path);
    const shared = new URLSearchParams(window.location.search);
    const host = () => openLogin({ goal: path.create, title: "Sign in to host a campaign" });
    return (
      <main className={shell} onClick={router.follow}>
        {place.at === "data" ? (
          <YourData signedIn={false} onBack={router.back} onOpenLogin={() => openLogin()} />
        ) : place.at === "join" ? (
          <Friends
            code={shared.get("code")?.trim().toUpperCase() || null}
            onCode={(code) => router.navigate(path.joinWith(code))}
            // Signing in comes back here, and goes on to choosing who to bring.
            onSignIn={openLogin}
            onHost={host}
          />
        ) : place.at === "campaign" || place.at === "character" || place.at === "group" ? (
          <Gate to={shared.has("question") ? "question" : shared.has("episode") ? "episode" : "campaign"} onOpenLogin={() => openLogin()} />
        ) : place.at === "mist" ? (
          <SpeakingAs value={unpressed}>
            <Mist
              asked={OpenerId.safeParse(shared.get("asked")).data}
              onSignIn={(keeping) => openLogin({ goal: path.home, ...(keeping ? { title: "Sign in to keep your answer" } : {}) })}
              onHost={host}
              onLeave={() => void firstAnswer.drop()}
            />
          </SpeakingAs>
        ) : (
          // The landing page and the mist bring their own bar, and the menu behind it.
          <Landing
            onAnswer={(asked) => {
              router.navigate(path.mist(asked));
              window.scrollTo({ top: 0 });
            }}
            onOpenLogin={() => openLogin()}
            onHost={host}
          />
        )}
        {loginOpen && (
          <LoginDialog
            title={purpose?.title}
            note={purpose?.note}
            onSignIn={async (handle) => {
              if ((await session.signIn(handle, purpose?.goal)) === "simulated" && purpose?.goal) router.navigate(purpose.goal);
            }}
            onSignUp={() => session.signUp(purpose?.goal)}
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
  hasCampaign,
  navigate,
}: {
  player: Player;
  simulated: boolean;
  here: string;
  loading: boolean;
  failed: boolean;
  /** Or friends to play one with. */
  hasCampaign: boolean;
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
    destination.current ??= settled ? Promise.resolve(null) : whereTo(player.did, hasCampaign);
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
  }, [arriving, loading, settled, player.did, hasCampaign, navigate]);
}

/** The page to arrive on, or null for home. */
async function whereTo(did: string, hasCampaign: boolean): Promise<string | null> {
  const answered = (await firstAnswer.held())?.opener;
  // Nothing to look up: the tavern is home to anyone in a campaign.
  if (hasCampaign && !answered) return null;
  const [made, owned] = await Promise.all([creations.list(did), fetchMyCharacters(did)]);
  const arrival = arrivalFor({
    creations: made,
    hasCharacter: owned.length > 0 || made.some((c) => c.creation.status === "confirmed"),
    hasCampaign,
    answered,
  });
  switch (arrival.to) {
    case "creation":
      return path.creation(arrival.id);
    case "new-character":
      return path.creation((await creations.start(did)).id);
    case "home":
      return null;
  }
}

/**
 * Signed-in shell: the menu on the left (home, your campaigns), and you on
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
  const address = placeOf(router.path);
  // The mist is where you sign in. Signed in, it leads home, which knows where you belong.
  const place: Place = address.at === "mist" ? { at: "home" } : address;
  const { tables, chats, deleted, mayHost, loading, failed: tablesFailed, reload: reloadTables } = useTables(player.did, session.simulated);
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
  useArrival({ player, simulated: session.simulated, here: place.at === "home" ? path.home : router.path, loading, failed: tablesFailed, hasCampaign: tables.length + chats.length > 0, navigate });
  const actions = upNextActions(player, tables, sent, heard, chats);
  const pending = loading ? 0 : actions.length;
  // The left one says where you are, the right one who.
  const [menu, setMenu] = useState<"places" | "you" | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const query = new URLSearchParams(window.location.search);

  const signOut = async () => {
    navigate(path.home);
    await stopAlertsForSignOut();
    session.signOut();
  };

  const campaignId = place.at === "campaign" || place.at === "character" ? place.campaignId : undefined;
  const joined = (to: Joined) => {
    reloadTables();
    navigate(to.campaignId ? path.campaign(to.campaignId) : path.group(to.chatId));
  };
  const waiting = new Set(actions.flatMap((a) => (a.campaignId ? [a.campaignId] : [])));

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
            inviteCode={query.get("invite") ?? undefined}
            onBack={() => navigate(path.characters)}
            onStartedOver={(id) => navigate(path.creation(id, query.get("invite") ?? undefined))}
            onSeated={joined}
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
            voice={voice}
            alerts={alerts}
            heard={heard.get(place.campaignId) ?? 0}
            onHeard={onHeard}
            episode={Number(query.get("episode")) || undefined}
            question={query.get("question") ?? undefined}
            post={query.get("post") ?? undefined}
            onSeated={reloadTables}
            onLeft={() => {
              reloadTables();
              navigate(path.campaigns);
            }}
          />
        );
      case "group":
        return (
          <Group
            key={place.chatId}
            did={player.did}
            chat={chats.find((c) => c.id === place.chatId)}
            loading={loading}
            failed={tablesFailed}
            onChanged={reloadTables}
            onJoined={joined}
            onGone={() => {
              reloadTables();
              navigate(path.campaigns);
            }}
          />
        );
      case "dm":
        return (
          <Suspense fallback={<Page width="console"><p className="type-muted">Loading…</p></Page>}>
            <DmConsole did={player.did} campaign={query.get("campaign")} tables={tables} loading={loading} failed={tablesFailed} onRetry={reloadTables} onLeave={reloadTables} onDeleted={() => navigate(path.campaigns)} />
          </Suspense>
        );
      case "create":
        return loading ? (
          <Page>
            <p className="type-muted">Loading…</p>
          </Page>
        ) : (
          <CreateCampaign player={player} invited={mayHost !== false} chats={chats} chatId={query.get("group") ?? undefined} onBack={back} onCreated={reloadTables} />
        );
      case "startGroup":
        return <StartGroup did={player.did} onBack={back} onStarted={joined} />;
      case "join":
        return (
          <JoinInvite
            player={player}
            initialCode={query.get("code") ?? undefined}
            onBack={back}
            onMakeNew={async (code) => navigate(path.creation((await creations.start(player.did)).id, code))}
            onJoined={joined}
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
            voice={voice}
            mySeal={mySeal}
            alerts={alerts}
            simulated={session.simulated}
            onSignOut={() => void signOut()}
          />
        );
      case "characters":
        return (
          <Characters
            player={player}
            tables={tables}
            tablesFailed={tablesFailed}
            onRetryTables={reloadTables}
            simulated={session.simulated}
            onStarted={(id) => navigate(path.creation(id))}
          />
        );
      case "campaigns":
        return <Campaigns tables={tables} chats={chats} deleted={deleted} waiting={waiting} loading={loading} failed={tablesFailed} onRetry={reloadTables} />;
      case "home":
        return (
          <>
            {!session.simulated && tables.map((t) => <WatchCampaign key={t.id} campaignId={t.id} onChanged={reloadTables} />)}
            <Home
              player={player}
              simulated={session.simulated}
              tables={tables}
              chats={chats}
              actions={actions}
              answered={answeredNotes(player, tables, sent)}
              alerts={alerts}
              loading={loading || voice.loading}
              failed={tablesFailed || voice.loadFailed || tables.some((t) => t.partial)}
              onRetry={() => {
                reloadTables();
                voice.reload();
              }}
            />
          </>
        );
    }
  };

  return (
    <MayHost value={mayHost}>
      <InLand value={FIRST_LAND}>
        <main className={shell} onClick={router.follow}>
          {/* The walk to the tavern brings its own woods. */}
          {place.at !== "creation" && <Backdrop />}
          <TopBar
            wide={place.at === "dm"}
            // Someone on the walk to the tavern has one thing to do, and they're doing it.
            pending={place.at === "creation" ? 0 : pending}
            youSeal={youSeal}
            onYou={() => setMenu("you")}
            onMenu={() => setMenu("places")}
            note={
              session.simulated && (
                <span className="type-meta" title="No orchestrator reachable — signed in with a local stand-in session.">
                  demo session
                </span>
              )
            }
          />

          <SpeakingAs value={youSeal}>{page()}</SpeakingAs>

          {menu === "places" && (
            <SideMenu
              onClose={closeMenu}
              tables={tables}
              chats={chats}
              loading={loading}
              failed={tablesFailed}
              onRetry={reloadTables}
              pending={pending}
              waiting={waiting}
              here={place.at === "home" ? place.at : place.at === "group" ? place.chatId : campaignId}
            />
          )}
          {menu === "you" && (
            <YouMenu
              player={player}
              seal={youSeal}
              voice={voice.loading ? "Loading…" : voiceStanding(voice)}
              tables={tables}
              here={router.path}
              inCampaign={campaignId}
              onSignOut={() => void signOut()}
              onClose={closeMenu}
            />
          )}
        </main>
      </InLand>
    </MayHost>
  );
}
