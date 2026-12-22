import { color } from "@bardcast/brand";
import type { AlertKind } from "@bardcast/domain";
import type { Alerts } from "../alerts.js";
import { styles } from "../ui.js";

const KINDS: Array<{ kind: AlertKind; label: string; dmOnly?: true }> = [
  { kind: "episode", label: "New episodes" },
  { kind: "question", label: "Questions from your DM" },
  { kind: "secret", label: "Secrets your players tell you", dmOnly: true },
];

/** The alert switch, in words that say what this device can do. */
export function AlertsControl({ alerts }: { alerts: Alerts }) {
  const { state, busy, error, kinds, runsCampaign, turnOn, setKind, turnOff } = alerts;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
      <p style={{ ...styles.muted, margin: 0 }}>
        {state === "on"
          ? "On for this device. Tell me about:"
          : state === "install"
            ? "On an iPhone or iPad, alerts only work from your Home Screen. Tap Share, then Add to Home Screen, then open Bardcast from there."
            : state === "blocked"
              ? "Your browser is blocking alerts from Bardcast. You can allow them in its settings, then reload this page."
              : state === "unsupported"
                ? "This browser can't show alerts. Try another browser or your phone."
                : runsCampaign
                  ? "Get an alert on this device for new episodes, questions from your DM, and secrets your players tell you."
                  : "Get an alert on this device for new episodes and questions from your DM."}
      </p>
      {state === "on" &&
        KINDS.filter((k) => !k.dmOnly || runsCampaign).map(({ kind, label }) => (
          <label key={kind} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 32, fontSize: 15 }}>
            <input type="checkbox" checked={kinds.includes(kind)} disabled={busy} onChange={(e) => void setKind(kind, e.target.checked)} style={{ width: 18, height: 18, accentColor: color.moss }} />
            {label}
          </label>
        ))}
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
