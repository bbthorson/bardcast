import { Button, Dialog, Field, Notice } from "@bardcast/app-kit";
import { voice } from "@bardcast/brand";
import {
  createSignInController,
  type AuthError,
  type HandleSuggestion,
  type RecentAccount,
  type SignInController,
} from "@phonicfactory/atproto-cf-auth/client";
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { recentAccounts } from "../session.js";

/**
 * The sign-in dialog. Sign-in lives behind a header button now (not a full-page
 * gate), so the marketing landing stays visible behind this overlay.
 *
 * The state is `@phonicfactory/atproto-cf-auth`'s sign-in controller (handle
 * normalising and checking, one sign-in at a time, leaving "loading" when the
 * page comes back from the back/forward cache, remembered accounts); the markup
 * is ours, in Felt & Vellum. Handles are suggested as they type, which sends
 * what they've typed to Bluesky's public search: the dialog and Your data say so.
 *
 * The candle rule applies while it's open: with a remembered account, the
 * newest one's card is the single lit action; without, the submit is.
 */
interface LoginDialogProps {
  /** What signing in is for, when it's for something in particular. */
  title?: string | undefined;
  /** Why they need to, if it wants saying. */
  note?: string | undefined;
  /** Navigate to the player's PDS, or throw an `AuthError`. */
  onSignIn: (handle: string) => Promise<void>;
  /** Navigate to the sign-up host, or throw an `AuthError`. */
  onSignUp: () => Promise<void>;
  /** A sign-in that failed at the PDS and came back as `?auth_error=`. */
  error: AuthError | null;
  onClose: () => void;
}

export function LoginDialog(props: LoginDialogProps) {
  // One controller per open dialog, made in an effect so StrictMode's
  // mount/unmount/mount never reuses a destroyed one. Its callbacks read the
  // latest props through refs.
  const signInRef = useRef(props.onSignIn);
  const signUpRef = useRef(props.onSignUp);
  useEffect(() => {
    signInRef.current = props.onSignIn;
    signUpRef.current = props.onSignUp;
  });
  const [controller, setController] = useState<SignInController | null>(null);
  useEffect(() => {
    const c = createSignInController({
      signIn: (handle) => signInRef.current(handle),
      signUp: () => signUpRef.current(),
      accounts: recentAccounts,
      typeahead: true,
      limit: 4,
    });
    setController(c);
    return () => c.destroy();
  }, []);
  return controller ? <SignIn {...props} controller={controller} /> : null;
}

function SignIn({ controller, title = "Sign in", note, error, onClose }: LoginDialogProps & { controller: SignInController }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (error) controller.setError(error);
  }, [controller, error]);

  // A remembered account's card takes focus; without one, the field does.
  const cardRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    (cardRef.current ?? inputRef.current)?.focus();
  }, [controller]);

  const loading = state.status === "loading";
  const hasAccounts = state.accounts.length > 0;
  const canSubmit = state.query.trim().length > 0 && !loading;

  return (
    <Dialog label="Sign in to Bardcast" onClose={onClose} className="w-dialog overflow-visible font-ui">
      <div className="card relative">
        <Button look="icon" aria-label="Close" onClick={onClose} className={`absolute top-1.5 right-1.5 ${cross}`}>
          ×
        </Button>
        <h2 className="type-h2 mr-9 wrap-anywhere">{title}</h2>
        {note && <p className="mt-1">{note}</p>}
        <p className="type-muted mt-1">Use your Bluesky handle, or any AT Protocol handle. We look it up on Bluesky as you type.</p>

        {hasAccounts && (
          <>
            <ul aria-label="Accounts on this device" className={accountList}>
              {state.accounts.map((account, i) => (
                <AccountCard
                  key={account.did}
                  account={account}
                  lit={i === 0}
                  focusRef={i === 0 ? cardRef : undefined}
                  disabled={loading}
                  pending={loading && isAccount(state.pending, [account])}
                  onChoose={() => void controller.choose(account)}
                  onForget={() => void controller.forget(account.did)}
                />
              ))}
            </ul>
            <p className={divider}>or use another handle</p>
          </>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) void controller.submit();
          }}
        >
          <Field label="Your handle" className="mt-4">
            {(control) => (
              // The package's HANDLE_INPUT_ATTRIBUTES, in React's spelling.
              <div className="relative">
              <input
                {...control}
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={state.suggestions.length > 0}
                aria-controls={SUGGESTIONS}
                aria-activedescendant={state.activeIndex >= 0 ? optionId(state.activeIndex) : undefined}
                onKeyDown={(e) => {
                  if (!state.suggestions.length) return;
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") controller.moveActive(e.key === "ArrowDown" ? 1 : -1);
                  else if (e.key === "Escape") controller.closeSuggestions();
                  else return;
                  // Escape closes the list first, and the dialog only the next time.
                  e.preventDefault();
                }}
                onBlur={() => controller.closeSuggestions()}
                ref={inputRef}
                name="handle"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="field"
                placeholder="you.bsky.social"
                value={state.query}
                onChange={(e) => controller.setQuery(e.target.value)}
              />
              <Suggestions found={state.suggestions} active={state.activeIndex} onHover={(i) => controller.setActive(i)} onChoose={(s) => void controller.choose(s)} />
              </div>
            )}
          </Field>
          {state.error && (
            <Notice tone="bad" className="mt-2">
              {state.error.message}
            </Notice>
          )}
          {/* The candle when no account is remembered; otherwise the card above has it. */}
          <Button type="submit" look={hasAccounts ? "secondary" : "next"} className="mt-4 w-full" disabled={!canSubmit}>
            {loading && state.action === "sign-in" && !isAccount(state.pending, state.accounts) ? "Opening sign-in…" : "Sign in with your handle"}
          </Button>
        </form>

        <p className="type-muted mt-4 text-center">
          No handle yet?{" "}
          <Button
            look="link"
            href="https://bsky.app"
            aria-disabled={loading}
            onClick={(e) => {
              // Opened in a new tab, it's just Bluesky. Followed here, signing up brings them back signed in.
              if (e.metaKey || e.ctrlKey || e.shiftKey) return;
              e.preventDefault();
              if (!loading) void controller.signUp();
            }}
          >
            {loading && state.action === "sign-up" ? "Opening Bluesky…" : "Create one on Bluesky"}
          </Button>
        </p>
        <p className="type-small mt-3">
          You'll sign in on Bluesky (or your own host). Bardcast never sees your password. {voice.savingIsPublic}
        </p>
      </div>
    </Dialog>
  );
}

function isAccount(pending: string | null, accounts: readonly RecentAccount[]): boolean {
  return pending !== null && accounts.some((a) => a.did === pending || a.handle === pending);
}

const SUGGESTIONS = "handle-suggestions";
const optionId = (i: number) => `${SUGGESTIONS}-${i}`;

/** Accounts that match what's typed so far, laid over the rest of the dialog. */
function Suggestions({ found, active, onHover, onChoose }: { found: readonly HandleSuggestion[]; active: number; onHover: (i: number) => void; onChoose: (account: HandleSuggestion) => void }) {
  return (
    <ul id={SUGGESTIONS} role="listbox" aria-label="Matching accounts" hidden={!found.length} className="absolute inset-x-0 top-full z-1 list-none rounded-well border border-sheet-line bg-sheet-raised p-1 shadow-sheet">
      {found.map((account, i) => (
        <li
          key={account.did}
          id={optionId(i)}
          role="option"
          aria-selected={i === active}
          // The field keeps the keyboard, so the list doesn't close under the press.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChoose(account)}
          onMouseEnter={() => onHover(i)}
          className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-chip px-2.5 py-1 ${i === active ? "bg-sheet-line" : "bg-transparent"}`}
        >
          {account.avatar ? (
            <img src={account.avatar} alt="" width={32} height={32} className={avatar} referrerPolicy="no-referrer" />
          ) : (
            <span aria-hidden className={`bg-learning ${avatar}`} />
          )}
          <span className="flex min-w-0 flex-col leading-tight">
            <span className={`font-semibold ${ellipsis}`}>{account.displayName ?? account.handle}</span>
            <span className={`text-note text-sheet-words-dim ${ellipsis}`}>@{account.handle}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** "Continue as" for an account this device signed in with, and its ✕ to forget it. */
function AccountCard({
  account,
  lit,
  focusRef,
  disabled,
  pending,
  onChoose,
  onForget,
}: {
  account: RecentAccount;
  lit: boolean;
  focusRef: RefObject<HTMLButtonElement | null> | undefined;
  disabled: boolean;
  pending: boolean;
  onChoose: () => void;
  onForget: () => void;
}) {
  const name = account.displayName?.trim() || `@${account.handle}`;
  return (
    <li className="flex items-center gap-1.5">
      <Button
        ref={focusRef}
        look={lit ? "next" : "secondary"}
        disabled={disabled}
        onClick={onChoose}
        aria-label={`Continue as @${account.handle}`}
        className="min-w-0 flex-1 justify-start gap-3 px-7 py-0"
      >
        {account.avatar ? (
          <img src={account.avatar} alt="" width={32} height={32} className={avatar} referrerPolicy="no-referrer" />
        ) : (
          <span aria-hidden className={`inline-flex items-center justify-center text-label text-words ${avatar} ${lit ? "bg-ground" : "bg-ground-raised"}`}>
            {account.handle.charAt(0).toUpperCase()}
          </span>
        )}
        <span className="flex min-w-0 flex-col items-start leading-[1.2]">
          <span className={ellipsis}>{pending ? "Opening sign-in…" : `Continue as ${name}`}</span>
          {account.displayName && (
            <span className={`text-note font-normal opacity-80 ${ellipsis}`}>@{account.handle}</span>
          )}
        </span>
      </Button>
      <Button look="icon" aria-label={`Forget @${account.handle} on this device`} onClick={onForget} disabled={disabled} className={cross}>
        ×
      </Button>
    </li>
  );
}

const cross = "text-headline leading-none";

const accountList = "mt-4 flex list-none flex-col gap-2";

const avatar = "size-8 flex-none rounded-chip object-cover";

const ellipsis = "max-w-full overflow-hidden text-ellipsis whitespace-nowrap";

const divider = "type-meta mt-4 mb-3 text-center";
