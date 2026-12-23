import { Button } from "@bardcast/app-kit";
import { font, on } from "@bardcast/brand";
import type { CharacterReadiness } from "@bardcast/domain";
import { path } from "../routes.js";
import { INTENT } from "./labels.js";
import { styles } from "./styles.js";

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
    <article style={{ ...styles.well, borderColor: r.ready ? on.good : on.line }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", marginBottom: 12, gap: "2px 8px" }}>
        <h3 style={styles.h3}>{displayName}</h3>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Button look="link" href={path.character(campaignId, id)} style={{ ...styles.meta, fontSize: 13, whiteSpace: "nowrap" }}>
            Sheet
          </Button>
          <span
            style={{
              fontFamily: font.mono,
              fontSize: 13,
              color: r.ready ? on.good : on.dim,
            }}
          >
            {r.ready ? "ready" : "gathering"}
          </span>
        </div>
      </div>
      <Axis label="Sheet" pct={r.sheet.progress} detail={r.sheet.detail} />
      <Axis label="Behavior" pct={r.behavior.progress} detail={r.behavior.detail} />
      <Axis label="Voice" pct={r.voice.progress} detail={r.voice.detail} />
      {!r.ready && r.nextFocus && (
        <p style={{ ...styles.muted, margin: "8px 0 0", fontSize: 13 }}>
          Ask about: <strong style={{ color: on.text }}>{INTENT[r.nextFocus]}</strong>
        </p>
      )}
    </article>
  );
}

function Axis({ label, pct, detail }: { label: string; pct: number; detail: string }) {
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14, marginBottom: 4 }}>
        <span>{label}</span>
        <span style={styles.small}>{detail}</span>
      </div>
      <div style={{ height: 4, background: on.line, borderRadius: 2, overflow: "hidden" }}>
        <div style={{ height: "100%", background: on.good, width: `${Math.round(pct * 100)}%` }} />
      </div>
    </div>
  );
}
