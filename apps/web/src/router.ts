import { useCallback, useEffect, useState, type MouseEvent } from "react";

/**
 * A tiny history-based router — enough to give each view a real URL so the
 * browser back/forward buttons work and a refresh keeps your place. We don't
 * pull in a router dependency for a handful of views; the Cloudflare Worker
 * serves index.html for any path (assets.not_found_handling: single-page-app),
 * so deep links resolve here.
 *
 * `navigate` pushes a new history entry; `back` pops one (falling back to home
 * when there's nowhere in-app to return to, e.g. a fresh deep link).
 *
 * We track an in-app depth in `history.state.idx` rather than trusting
 * `history.length` — the latter counts entries from before the app loaded, so a
 * deep link opened after visiting another site would let `back` walk right out
 * of the app.
 */
function currentIdx(): number {
  return (window.history.state as { idx?: number } | null)?.idx ?? 0;
}

const here = () => window.location.pathname + window.location.search;

export function useRouter() {
  // The query too, so going from `/join` to `/join?code=…` is somewhere new.
  const [at, setAt] = useState(here);
  const path = at.split("?")[0]!;

  useEffect(() => {
    // Stamp the entry we loaded on as depth 0 so `back` knows there's nothing
    // in-app behind it.
    if (window.history.state === null) window.history.replaceState({ idx: 0 }, "");
    const onPop = () => setAt(here());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // `to` may carry a query (`/join?code=…`); routes match on the path alone, and screens read the query.
  const navigate = useCallback((to: string) => {
    if (to !== here()) {
      window.history.pushState({ idx: currentIdx() + 1 }, "", to);
      setAt(to);
    }
  }, []);

  const back = useCallback(() => {
    if (currentIdx() > 0) window.history.back();
    else navigate("/");
  }, [navigate]);

  /** Put on the page's `onClick`: a plain link to somewhere in Bardcast changes the page without loading the app again. */
  const follow = useCallback(
    (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a") : null;
      if (!link || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (link.target || link.hasAttribute("download") || link.origin !== window.location.origin || /^\/(api|atproto)\//.test(link.pathname) || link.hash) return;
      e.preventDefault();
      navigate(link.pathname + link.search);
      window.scrollTo({ top: 0 });
    },
    [navigate],
  );

  return { path, navigate, back, follow };
}
