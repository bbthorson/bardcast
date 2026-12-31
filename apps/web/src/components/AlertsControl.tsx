import { Button, Notice } from "@bardcast/app-kit";
import { ALERT_KINDS, alertKindsFor } from "@bardcast/domain";
import type { Alerts } from "../alerts.js";

/** The alert switch, in words that say what this device can do. */
export function AlertsControl({ alerts }: { alerts: Alerts }) {
  const { state, busy, error, kinds, runsCampaign, operator, turnOn, setKind, turnOff } = alerts;
  return (
    <div className="flex flex-col items-start gap-2.5">
      <p className="type-muted">
        {state === "on"
          ? "On for this device. Tell me about:"
          : state === "install"
            ? "On an iPhone or iPad, alerts only work from your Home Screen. Tap Share, then Add to Home Screen, then open Bardcast from there."
            : state === "blocked"
              ? "Your browser is blocking alerts from Bardcast. You can allow them in its settings, then reload this page."
              : state === "unsupported"
                ? "This browser can't show alerts. Try another browser or your phone."
                : runsCampaign
                  ? "Get an alert on this device for new episodes, secrets your players tell you, and when someone talks to you or a quiet campaign gets talking."
                  : "Get an alert on this device when someone talks to you or a quiet campaign gets talking, and for new episodes and questions from your DM."}
      </p>
      {state === "on" &&
        alertKindsFor({ dm: runsCampaign, operator }).map((kind) => (
          <label key={kind} className="flex min-h-8 items-center gap-2.5 text-button-small">
            <input type="checkbox" checked={kinds.includes(kind)} disabled={busy} onChange={(e) => void setKind(kind, e.target.checked)} className="size-4.5 accent-on-good" />
            {ALERT_KINDS[kind].label}
          </label>
        ))}
      {(state === "off" || state === "on") && (
        <Button disabled={busy} onClick={() => void (state === "on" ? turnOff() : turnOn())}>
          {busy ? "One moment…" : state === "on" ? "Turn off alerts" : "Turn on alerts"}
        </Button>
      )}
      {error && (
        <Notice tone="bad">{error}</Notice>
      )}
    </div>
  );
}
