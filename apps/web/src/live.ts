import { ORCHESTRATOR } from "@bardcast/app-kit";
import { useEffect, useRef } from "react";

/** How long to wait before trying the line again, and the longest that gets. */
const AGAIN_MS = 2_000;
const AGAIN_MAX_MS = 60_000;
/** Over an open line, only every so many checks. */
const OPEN_LINE_CHECKS = 4;

/**
 * Look again whenever the server says this has moved on: a campaign, or a
 * character being made. It only says that something changed. A phone drops the
 * line when it locks, so coming back looks too. It may never connect (there's
 * nothing to connect to off Workers): with `checkEveryMs` it looks that often
 * while somebody is there to see, and less often over a line that looks fine:
 * one can die without the phone noticing.
 */
export function useLive(watched: { campaign: string } | { creation: string } | null, onChanged: () => void, checkEveryMs?: number): void {
  const at = !watched ? null : "campaign" in watched ? `campaigns/${encodeURIComponent(watched.campaign)}` : `creations/${encodeURIComponent(watched.creation)}`;
  const latest = useRef(onChanged);
  useEffect(() => {
    latest.current = onChanged;
  }, [onChanged]);

  useEffect(() => {
    if (!at) return;
    const url = new URL(`${ORCHESTRATOR}/api/${at}/live`, window.location.href);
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
    let checks = 0;
    const check = checkEveryMs
      ? window.setInterval(() => {
          const due = socket?.readyState !== WebSocket.OPEN || ++checks % OPEN_LINE_CHECKS === 0;
          if (due && document.visibilityState === "visible") latest.current();
        }, checkEveryMs)
      : undefined;
    document.addEventListener("visibilitychange", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.clearTimeout(timer);
      window.clearInterval(check);
      const line = socket;
      socket = null;
      line?.close();
    };
  }, [at, checkEveryMs]);
}

/** Without a line to it, how often to look at a campaign somebody has open. */
const CAMPAIGN_CHECK_MS = 30_000;

export function useLiveCampaign(campaignId: string | null, onChanged: () => void): void {
  useLive(campaignId ? { campaign: campaignId } : null, onChanged, CAMPAIGN_CHECK_MS);
}

/** Watches one of several campaigns. Shows nothing. */
export function WatchCampaign({ campaignId, onChanged }: { campaignId: string; onChanged: () => void }) {
  useLiveCampaign(campaignId, onChanged);
  return null;
}
