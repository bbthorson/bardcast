import { Button } from "@bardcast/app-kit";
import type { CharacterReadiness } from "@bardcast/domain";
import { path } from "../routes.js";
import { INTENT } from "./labels.js";

export function CharacterCard({
  id,
  campaignId,
  displayName,
  r,
}: {
  id: string;
  campaignId: string;
  displayName: string;
  r: CharacterReadiness;
}) {
  return (
    <article className={`well ${r.ready ? "border-on-good" : "border-on-line"}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <h3 className="type-h3">{displayName}</h3>
        <div className="flex items-center gap-2">
          <Button look="link" href={path.character(campaignId, id)} className="type-meta text-note whitespace-nowrap text-on-dim">
            Sheet
          </Button>
          <span
            className={`font-mono text-note ${r.ready ? "text-on-good" : "text-on-dim"}`}
          >
            {r.ready ? "ready" : "gathering"}
          </span>
        </div>
      </div>
      <Axis label="Sheet" pct={r.sheet.progress} detail={r.sheet.detail} />
      <Axis label="Behavior" pct={r.behavior.progress} detail={r.behavior.detail} />
      <Axis label="Voice" pct={r.voice.progress} detail={r.voice.detail} />
      {!r.ready && r.nextFocus && (
        <p className="type-muted mt-2 text-note">
          Ask about: <strong className="text-on">{INTENT[r.nextFocus]}</strong>
        </p>
      )}
    </article>
  );
}

function Axis({ label, pct, detail }: { label: string; pct: number; detail: string }) {
  return (
    <div className="mb-1.5">
      <div className="mb-1 flex justify-between gap-2 text-label">
        <span>{label}</span>
        <span className="type-small">{detail}</span>
      </div>
      <div className="h-1 overflow-hidden rounded-bar bg-on-line">
        <div className="h-full bg-on-good" style={{ width: `${Math.round(pct * 100)}%` }} />
      </div>
    </div>
  );
}
