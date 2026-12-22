import { color } from "@bardcast/brand";
import type { Alerts } from "../alerts.js";
import { styles } from "../ui.js";

/** The new-episode alert switch, in words that say what this device can do. */
export function AlertsControl({ alerts }: { alerts: Alerts }) {
  const { state, busy, error, turnOn, turnOff } = alerts;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
      <p style={{ ...styles.muted, margin: 0 }}>
        {state === "on"
          ? "On. We'll tell you on this device when a new episode is out."
          : state === "install"
            ? "On an iPhone or iPad, alerts only work from your Home Screen. Tap Share, then Add to Home Screen, then open Bardcast from there."
            : state === "blocked"
              ? "Your browser is blocking alerts from Bardcast. You can allow them in its settings, then reload this page."
              : state === "unsupported"
                ? "This browser can't show alerts. Try another browser or your phone."
                : "Get an alert on this device when a new episode is out."}
      </p>
      {(state === "off" || state === "on") && (
        <button style={styles.compact} disabled={busy} onClick={() => void (state === "on" ? turnOff() : turnOn())}>
          {busy ? "One moment…" : state === "on" ? "Turn off alerts" : "Turn on alerts"}
        </button>
      )}
      {error && (
        <p role="alert" style={{ color: color.hearthSoft, fontSize: 14, margin: 0 }}>
          {error}
        </p>
      )}
    </div>
  );
}
