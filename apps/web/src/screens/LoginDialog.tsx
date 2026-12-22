import { color, shape, wash } from "@bardcast/brand";
import {
  createSignInController,
  type AuthError,
  type RecentAccount,
  type SignInController,
} from "@bbthorson/atproto-cf-auth/client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { recentAccounts } from "../session.js";
import { styles } from "../ui.js";

/**
 * The sign-in dialog. Login lives behind a header button now (not a full-page
 * gate), so the marketing landing stays visible behind this overlay.
 *
 * The state is `@bbthorson/atproto-cf-auth`'s sign-in controller (handle
 * normalising and checking, one sign-in at a time, leaving "loading" when the
 * page comes back from the back/forward cache, remembered accounts); the markup
 * is ours, in Felt & Vellum. Typeahead stays off: it would send every
 * keystroke to Bluesky's public API.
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
    });
    setController(c);
    return () => c.destroy();
  }, []);
  return controller ? <Dialog {...props} controller={controller} /> : null;
}

function Dialog({ controller, title = "Sign in", error, onClose }: LoginDialogProps & { controller: SignInController }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (error) controller.setError(error);
  }, [controller, error]);

  useEffect(() => {
    // With a remembered account, its card takes focus (autoFocus); otherwise the field.
    if (controller.getState().accounts.length === 0) inputRef.current?.focus();
  }, [controller]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const loading = state.status === "loading";
  const hasAccounts = state.accounts.length > 0;
  const canSubmit = state.query.trim().length > 0 && !loading;

  return (
    <div
      style={overlay}
      onMouseDown={(e) => {
        // Close only when the backdrop itself is clicked, not the dialog.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Sign in to Bardcast" style={{ ...styles.card, width: "100%", maxWidth: 420, position: "relative" }}>
        <button aria-label="Close" onClick={onClose} style={closeBtn}>
          ×
        </button>
        <h2 style={{ ...styles.h2, marginBottom: "0.25rem" }}>{title}</h2>
        <p style={{ ...styles.muted, marginTop: 0 }}>Use your Bluesky handle, or any AT Protocol handle.</p>

        {hasAccounts && (
          <>
            <ul aria-label="Accounts on this device" style={accountList}>
              {state.accounts.map((account, i) => (
                <AccountCard
                  key={account.did}
                  account={account}
                  lit={i === 0}
                  autoFocus={i === 0}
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
          <label htmlFor="handle" style={styles.label}>
            Your handle
          </label>
          {/* The package's HANDLE_INPUT_ATTRIBUTES, in React's spelling. */}
          <input
            ref={inputRef}
            id="handle"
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
          {state.error && (
            <p role="alert" style={{ color: color.hearthSoft, fontSize: "0.85rem", marginTop: "0.5rem", marginBottom: 0 }}>
              {state.error.message}
            </p>
          )}
          {/* The candle when no account is remembered; otherwise the card above has it. */}
          <button
            type="submit"
            style={{ ...(hasAccounts ? styles.secondary : styles.candle), width: "100%", marginTop: "1rem", ...(canSubmit ? null : styles.disabled) }}
            disabled={!canSubmit}
          >
            {loading && state.action === "sign-in" && !isAccount(state.pending, state.accounts) ? "Opening sign-in…" : "Sign in with your handle"}
          </button>
        </form>

        <p style={{ ...styles.muted, fontSize: "0.9rem", marginTop: "1rem", marginBottom: 0, textAlign: "center" }}>
          No handle yet?{" "}
          <button type="button" style={linkBtn} disabled={loading} onClick={() => void controller.signUp()}>
            {loading && state.action === "sign-up" ? "Opening Bluesky…" : "Create one on Bluesky"}
          </button>
        </p>
        <p style={{ ...styles.muted, fontSize: "0.8rem", marginTop: "0.75rem", marginBottom: 0 }}>
          You'll sign in with your own provider, so we never see your password. Your characters stay with your account and come with you to
          every campaign.
        </p>
      </div>
    </div>
  );
}

function isAccount(pending: string | null, accounts: readonly RecentAccount[]): boolean {
  return pending !== null && accounts.some((a) => a.did === pending || a.handle === pending);
}

/** "Continue as" for an account this device signed in with, and its ✕ to forget it. */
function AccountCard({
  account,
  lit,
  autoFocus,
  disabled,
  pending,
  onChoose,
  onForget,
}: {
  account: RecentAccount;
  lit: boolean;
  autoFocus: boolean;
  disabled: boolean;
  pending: boolean;
  onChoose: () => void;
  onForget: () => void;
}) {
  const name = account.displayName?.trim() || `@${account.handle}`;
  return (
    <li style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <button
        type="button"
        autoFocus={autoFocus}
        disabled={disabled}
        onClick={onChoose}
        aria-label={`Continue as @${account.handle}`}
        style={{ ...(lit ? styles.candle : styles.secondary), flex: 1, minWidth: 0, justifyContent: "flex-start", padding: "0 28px", gap: 12 }}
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
      </button>
      <button type="button" aria-label={`Forget @${account.handle} on this device`} onClick={onForget} disabled={disabled} style={forgetBtn}>
        ×
      </button>
    </li>
  );
}

const overlay: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: wash.room,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "1.5rem",
  zIndex: 50,
};

const closeBtn: React.CSSProperties = {
  position: "absolute",
  top: "0.5rem",
  right: "0.75rem",
  background: "transparent",
  border: "none",
  color: color.chalkDim,
  fontSize: "1.6rem",
  lineHeight: 1,
  cursor: "pointer",
};

const accountList: React.CSSProperties = { listStyle: "none", margin: "1rem 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 8 };

const avatar: React.CSSProperties = { width: 32, height: 32, flex: "none", borderRadius: shape.radius.chip, objectFit: "cover" };

const ellipsis: React.CSSProperties = { maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };

const forgetBtn: React.CSSProperties = { ...closeBtn, position: "static", fontSize: "1.3rem", width: 36, height: 44, flex: "none" };

const divider: React.CSSProperties = { ...styles.meta, textAlign: "center", margin: "1rem 0 0.75rem" };

const linkBtn: React.CSSProperties = {
  background: "transparent",
  border: "none",
  padding: 0,
  font: "inherit",
  color: color.chalk,
  textDecoration: "underline",
  textUnderlineOffset: 3,
  cursor: "pointer",
};
