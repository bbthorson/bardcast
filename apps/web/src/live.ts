import { ORCHESTRATOR } from "@bardcast/app-kit";
import { useEffect, useRef } from "react";

/** How long to wait before trying the line again, and the longest that gets. */
const AGAIN_MS = 2_000;
const AGAIN_MAX_MS = 60_000;

/**
 * Look again whenever the server says a character being made has moved on. It
 * only says that something changed. A phone drops the line when it locks, so
 * coming back looks too. It may never connect (there's nothing to connect to
 * off Workers), so whoever uses this also checks back now and then.
 */
export function useLive(creationId: string | null, onChanged: () => void): void {
  const latest = useRef(onChanged);
  useEffect(() => {
    latest.current = onChanged;
  }, [onChanged]);

  useEffect(() => {
    if (!creationId) return;
    const url = new URL(`${ORCHESTRATOR}/api/creations/${encodeURIComponent(creationId)}/live`, window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    let socket: WebSocket | null = null;
    let timer: number | undefined;
    let wait = AGAIN_MS;

    const connect = () => {
      window.clearTimeout(timer);
      const line = new WebSocket(url);
      socket = line;
      line.onopen = () => {
        wait = AGAIN_MS;
        // Something may have changed just before we were listening.
        latest.current();
      };
      line.onmessage = () => latest.current();
      line.onclose = () => {
        if (socket !== line) return;
        socket = null;
        timer = window.setTimeout(connect, wait);
        wait = Math.min(wait * 2, AGAIN_MAX_MS);
      };
    };
    const back = () => {
      if (document.visibilityState !== "visible") return;
      latest.current();
      if (!socket) connect();
    };
    connect();
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.clearTimeout(timer);
      const line = socket;
      socket = null;
      line?.close();
    };
  }, [creationId]);
}
