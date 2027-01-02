import { Button, Field, Notice, useViewport } from "@bardcast/app-kit";
import type { AtTheFire } from "@bardcast/domain";
import { useEffect, useRef, useState } from "react";
import { fetchFire } from "../api.js";
import { FireLines } from "../components/FireLines.js";
import { FrontBar } from "../components/FrontBar.js";
import { Stage, useDock } from "../components/Stage.js";
import { path } from "../routes.js";
import { CampDock, CampWords, SIDEWAYS } from "./landing/Camp.js";
import { CAMP } from "./landing/demo.js";
import { Road, SEATS } from "./landing/Road.js";

const WHAT_IT_NEEDS = "Your character lives in your own account, so you need one. It's free, and it's also a Bluesky account.";
const NO_GOOD = "That invite has run out, or the code isn't quite right. Ask your friend for a new one.";

/** How much of the road there is below whoever's at the fire, with nothing lifting it. */
const UNDER_THEM = 170;

const together = (names: string[]) => `${new Intl.ListFormat("en").format(names)} ${names.length === 1 ? "is" : "are"} at the fire.`;

/**
 * The fire on the home page, for somebody with a friend's invite
 * (docs/onboarding.md): the friends who've said they may be seen are round it,
 * and joining them starts with signing in. Without a code that works it's
 * strangers, and somewhere to put one.
 */
export function Friends({
  code,
  onCode,
  onSignIn,
  onHost,
}: {
  /** From the link. */
  code: string | null;
  /** They typed one. */
  onCode: (code: string) => void;
  onSignIn: (why?: { title: string; note: string }) => void;
  onHost: () => void;
}) {
  const { vh } = useViewport();
  const [dockRef, dock] = useDock();
  const [typed, setTyped] = useState(code ?? "");
  /** What we found out about a code, so a new one is looked up before anything's said of it. */
  const [found, setFound] = useState<{ code: string; fire?: AtTheFire; problem?: string }>();
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    fetchFire(code).then(
      (fire) => {
        if (!cancelled) setFound(fire ? { code, fire } : { code, problem: NO_GOOD });
      },
      (err: unknown) => {
        if (!cancelled) setFound({ code, problem: err instanceof Error ? err.message : String(err) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [code, again]);
  const [speaking, setSpeaking] = useState<number | null>(null);
  const known = found?.code === code ? found : undefined;
  const fire = code ? known?.fire : undefined;
  /** Whoever has left a line says so themselves. */
  const quiet = fire?.friends.filter((f) => !f.line) ?? [];
  const said = fire !== undefined && quiet.length < fire.friends.length;
  const sideways = vh < SIDEWAYS;
  const looking = code !== null && !known;

  // What they typed in has gone, so the keyboard goes to who it found.
  const title = useRef<HTMLHeadingElement>(null);
  const group = fire?.group;
  useEffect(() => {
    if (group !== undefined) title.current?.focus({ preventScroll: true });
  }, [group]);

  const look = () => {
    const clean = typed.trim().toUpperCase();
    if (!clean) return;
    if (clean !== code) return onCode(clean);
    setFound(undefined);
    setAgain((n) => n + 1);
  };

  return (
    <>
      {/* A box for a code is tall, and so is what somebody says: it covers you and the rocks, not who's at the fire. */}
      <Road moment="idle_camp" sight={[]} speaking={speaking === null ? null : SEATS[speaking]!} lift={fire && !said ? dock : said && !sideways ? Math.max(0, dock - UNDER_THEM) : Math.min(dock, vh * 0.3)} friends={fire ? fire.friends : looking ? [] : undefined} />
      <Stage
        bar={<FrontBar onOpenLogin={() => onSignIn()} onHost={onHost} />}
        dockRef={dockRef}
        dock={
          fire ? (
            <>
              <FireLines code={code!} friends={fire.friends} onSpeaking={setSpeaking} />
              <CampDock>
                <Button look="quietGround" className="h-12" onClick={() => onSignIn()}>
                  Been here before? Sign in
                </Button>
                <Button look="next" onClick={() => onSignIn({ title: `Join ${fire.group}`, note: WHAT_IT_NEEDS })}>
                  Join them
                </Button>
              </CampDock>
            </>
          ) : looking ? null : (
            <form
              className="flex flex-col gap-[inherit]"
              onSubmit={(e) => {
                e.preventDefault();
                look();
              }}
            >
              <div className="sheet">
                <Field label="Invite code" help="It's in the link they sent you, after “code=”.">
                  {(control) => (
                    <input
                      {...control}
                      className="field font-mono tracking-typed uppercase"
                      autoCapitalize="characters"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      value={typed}
                      onChange={(e) => setTyped(e.target.value)}
                    />
                  )}
                </Field>
                {known?.problem && <Notice tone="bad">{known.problem}</Notice>}
              </div>
              <CampDock>
                <Button look="quietGround" className="h-12" href={path.home}>
                  I don't have one
                </Button>
                <Button type="submit" look="next" disabled={!typed.trim()}>
                  Look closer
                </Button>
              </CampDock>
            </form>
          )
        }
      >
        <CampWords>
          {fire ? (
            <>
              <p className="text-center font-display text-said text-balance text-on wrap-anywhere">{fire.from ? `@${fire.from}` : "Somebody"} saved you a seat.</p>
              <h1 ref={title} tabIndex={-1} className="type-h1 text-center text-hero text-balance wrap-anywhere outline-none">
                {fire.group}
              </h1>
              {/* Held sideways there isn't room for this and what they've said. */}
              {!(said && sideways) && <p className="text-center text-pretty text-on">{CAMP.what}</p>}
              {quiet.length > 0 && <p className="text-center text-pretty text-on">{together(quiet.map((f) => f.name))}</p>}
            </>
          ) : (
            <h1 className="type-h1 text-center text-hero text-balance" role={looking ? "status" : undefined}>
              {looking ? "There's a fire down the road…" : "You think you know them."}
            </h1>
          )}
        </CampWords>
      </Stage>
    </>
  );
}
