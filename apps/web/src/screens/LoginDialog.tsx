import { Button, Dialog, Field, Notice } from "@bardcast/app-kit";
import { color, font, shadow, shape } from "@bardcast/brand";
import {
  createSignInController,
  type AuthError,
  type HandleSuggestion,
  type RecentAccount,
  type SignInController,
} from "@bbthorson/atproto-cf-auth/client";
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { recentAccounts } from "../session.js";
import { styles } from "../ui.js";

/**
 * The sign-in dialog. Sign-in lives behind a header button now (not a full-page
 * gate), so the marketing landing stays visible behind this overlay.
 *
 * The state is `@bbthorson/atproto-cf-auth`'s sign-in controller (handle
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

function SignIn({ controller, title = "Sign in", error, onClose }: LoginDialogProps & { controller: SignInController }) {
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
    <Dialog label="Sign in to Bardcast" onClose={onClose} style={{ width: "min(420px, calc(100vw - 48px))", fontFamily: font.ui, overflow: "visible" }}>
      <div style={{ ...styles.card, position: "relative" }}>
        <Button look="icon" aria-label="Close" onClick={onClose} style={{ ...cross, position: "absolute", top: 6, right: 6 }}>
          ×
        </Button>
        <h2 style={{ ...styles.h2, marginRight: 36 }}>{title}</h2>
        <p style={{ ...styles.muted, marginTop: 4 }}>Use your Bluesky handle, or any AT Protocol handle. We look it up on Bluesky as you type.</p>

        {hasAccounts && (
          <>
            <ul aria-label="Accounts on this device" style={accountList}>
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
            <p style={divider}>or use another handle</p>
          </>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) void controller.submit();
          }}
        >
          <Field label="Your handle" style={{ marginTop: 16 }}>
            {(control) => (
              // The package's HANDLE_INPUT_ATTRIBUTES, in React's spelling.
              <div style={{ position: "relative" }}>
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
                style={styles.input}
                placeholder="you.bsky.social"
                value={state.query}
                onChange={(e) => controller.setQuery(e.target.value)}
              />
              <Suggestions found={state.suggestions} active={state.activeIndex} onHover={(i) => controller.setActive(i)} onChoose={(s) => void controller.choose(s)} />
              </div>
            )}
          </Field>
          {state.error && (
            <Notice tone="bad" style={{ marginTop: 8 }}>
              {state.error.message}
            </Notice>
          )}
          {/* The candle when no account is remembered; otherwise the card above has it. */}
          <Button type="submit" look={hasAccounts ? "secondary" : "candle"} style={{ width: "100%", marginTop: 16 }} disabled={!canSubmit}>
            {loading && state.action === "sign-in" && !isAccount(state.pending, state.accounts) ? "Opening sign-in…" : "Sign in with your handle"}
          </Button>
        </form>

        <p style={{ ...styles.muted, marginTop: 16, textAlign: "center" }}>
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
        <p style={{ ...styles.small, marginTop: 12 }}>
          You'll sign in on Bluesky (or your own host). Bardcast never sees your password. Your character is only public if you choose to
          save it to your own account. Recordings and episodes stay with you and your campaign.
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
    <ul id={SUGGESTIONS} role="listbox" aria-label="Matching accounts" hidden={!found.length} style={{ listStyle: "none", margin: 0, padding: 4, position: "absolute", top: "100%", left: 0, right: 0, zIndex: 1, background: color.vellumRaised, border: `1px solid ${color.vellumLine}`, borderRadius: shape.radius.well, boxShadow: shadow.sheet }}>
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
          style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 48, padding: "4px 10px", boxSizing: "border-box", cursor: "pointer", borderRadius: shape.radius.chip, background: i === active ? color.vellumLine : "transparent" }}
        >
          {account.avatar ? (
            <img src={account.avatar} alt="" width={32} height={32} style={avatar} referrerPolicy="no-referrer" />
          ) : (
            <span aria-hidden style={{ ...avatar, background: color.learning }} />
          )}
          <span style={{ display: "flex", flexDirection: "column", minWidth: 0, lineHeight: 1.25 }}>
            <span style={{ ...ellipsis, fontWeight: 600 }}>{account.displayName ?? account.handle}</span>
            <span style={{ ...ellipsis, fontSize: 13, color: color.inkDim }}>@{account.handle}</span>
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
    <li style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <Button
        ref={focusRef}
        look={lit ? "candle" : "secondary"}
        disabled={disabled}
        onClick={onChoose}
        aria-label={`Continue as @${account.handle}`}
        style={{ flex: 1, minWidth: 0, justifyContent: "flex-start", padding: "0 28px", gap: 12 }}
      >
        {account.avatar ? (
          <img src={account.avatar} alt="" width={32} height={32} style={avatar} referrerPolicy="no-referrer" />
        ) : (
          <span aria-hidden style={{ ...avatar, background: lit ? color.felt : color.feltRaised, color: color.chalk, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 14 }}>
            {account.handle.charAt(0).toUpperCase()}
          </span>
        )}
        <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", minWidth: 0, lineHeight: 1.2 }}>
          <span style={ellipsis}>{pending ? "Opening sign-in…" : `Continue as ${name}`}</span>
          {account.displayName && (
            <span style={{ ...ellipsis, fontSize: 13, fontWeight: 400, opacity: 0.8 }}>@{account.handle}</span>
          )}
        </span>
      </Button>
      <Button look="icon" aria-label={`Forget @${account.handle} on this device`} onClick={onForget} disabled={disabled} style={cross}>
        ×
      </Button>
    </li>
  );
}

const cross: React.CSSProperties = { fontSize: 24, lineHeight: 1 };

const accountList: React.CSSProperties = { listStyle: "none", margin: "1rem 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 8 };

const avatar: React.CSSProperties = { width: 32, height: 32, flex: "none", borderRadius: shape.radius.chip, objectFit: "cover" };

const ellipsis: React.CSSProperties = { maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };

const divider: React.CSSProperties = { ...styles.meta, textAlign: "center", margin: "1rem 0 0.75rem" };
