import { useCallback, useEffect, useState } from "react";
import { fetchAlertsKey, forgetDeviceApi, saveDeviceApi } from "./api.js";

/**
 * New-episode alerts on this device (Web Push; public/sw.js shows them).
 *
 *  - `hidden`: not known yet, or this Bardcast can't send any. Say nothing.
 *  - `unsupported`: this browser can't.
 *  - `install`: an iPhone or iPad, which only allows them from the Home Screen.
 *  - `blocked`: the player said no to the browser, and only its settings can undo that.
 */
export type AlertsState = "hidden" | "unsupported" | "install" | "blocked" | "off" | "on";

export interface Alerts {
  state: AlertsState;
  busy: boolean;
  error: string | null;
  turnOn: () => Promise<void>;
  turnOff: () => Promise<void>;
}

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
/** iPads call themselves Macs, but no Mac has a touch screen. */
const isApplePhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

async function currentSubscription(): Promise<PushSubscription | null> {
  return (await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription()) ?? null;
}

const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Whether a subscription was made with the key the server signs with now. One that wasn't never rings. */
function madeWith(subscription: PushSubscription, key: Uint8Array): boolean {
  const used = subscription.options.applicationServerKey;
  if (!used) return true;
  const bytes = new Uint8Array(used);
  return bytes.length === key.length && bytes.every((b, i) => b === key[i]);
}

export function useAlerts(did: string, simulated: boolean): Alerts {
  const [key, setKey] = useState<string | null>(null);
  const [state, setState] = useState<AlertsState>("hidden");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (simulated) return;
    let cancelled = false;
    (async (): Promise<AlertsState> => {
      const publicKey = await fetchAlertsKey();
      if (cancelled || !publicKey) return "hidden";
      setKey(publicKey);
      if (!supported()) return isApplePhone() ? "install" : "unsupported";
      if (Notification.permission === "denied") return "blocked";
      const subscription = await currentSubscription();
      if (!subscription || Notification.permission !== "granted" || !madeWith(subscription, keyBytes(publicKey))) return "off";
      // This device's alerts are for whoever is signed in on it now.
      await saveDeviceApi(subscription);
      return "on";
    })()
      .catch((): AlertsState => "hidden")
      .then((next) => {
        if (!cancelled) setState(next);
      });
    return () => {
      cancelled = true;
    };
  }, [did, simulated]);

  const turnOn = useCallback(async () => {
    if (!key) return;
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "blocked" : "off");
        return;
      }
      await navigator.serviceWorker.register("/sw.js");
      const { pushManager } = await navigator.serviceWorker.ready;
      const applicationServerKey = keyBytes(key);
      let subscription = await pushManager.getSubscription();
      if (subscription && !madeWith(subscription, applicationServerKey)) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      await saveDeviceApi(subscription);
      setState("on");
    } catch {
      setError("We couldn't turn on alerts. Try again.");
    } finally {
      setBusy(false);
    }
  }, [key]);

  const turnOff = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await stopAlerts();
      setState("off");
    } catch {
      setError("We couldn't turn off alerts. Try again.");
    } finally {
      setBusy(false);
    }
  }, []);

  return { state, busy, error, turnOn, turnOff };
}

/** Unsubscribing here is what stops them; telling the server just saves it trying. */
async function stopAlerts(): Promise<void> {
  const subscription = supported() ? await currentSubscription() : null;
  if (!subscription) return;
  await subscription.unsubscribe();
  await forgetDeviceApi(subscription.endpoint).catch(() => undefined);
}

/** Before signing out: the next person on this device shouldn't get this player's alerts. Never holds sign-out up for long. */
export async function stopAlertsForSignOut(): Promise<void> {
  await Promise.race([stopAlerts().catch(() => undefined), new Promise((done) => setTimeout(done, 2_000))]);
}
