import { color, font } from "@bardcast/brand";
import type { CharacterReadiness } from "@bardcast/domain";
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
    <article style={{ ...styles.card, borderColor: r.ready ? color.moss : color.feltLine }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "0.6rem", gap: 8 }}>
        <div>
          <h3 style={{ margin: 0, fontFamily: font.display, fontSize: "1.1rem" }}>{displayName}</h3>
          {displayName !== id && (
            <span style={{ fontFamily: font.mono, fontSize: "0.7rem", color: color.chalkDim }}>{id}</span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <a
            href={`/campaigns/${encodeURIComponent(campaignId)}/characters/${encodeURIComponent(id)}`}
            style={{ fontFamily: font.mono, fontSize: "0.72rem", color: color.chalkDim, textDecoration: "none" }}
          >
            Sheet ›
          </a>
          <span
            style={{
              fontFamily: font.mono,
              fontSize: "0.75rem",
              color: r.ready ? color.moss : color.chalkDim,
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
        <p style={{ ...styles.muted, margin: "8px 0 0", fontSize: "0.8rem" }}>
          Ask about: <strong style={{ color: color.chalk }}>{INTENT[r.nextFocus]}</strong>
        </p>
      )}
    </article>
  );
}

function Axis({ label, pct, detail }: { label: string; pct: number; detail: string }) {
  return (
    <div style={{ marginBottom: "0.4rem" }}>
      <div style={styles.axisHead}>
        <span>{label}</span>
        <span style={styles.muted}>{detail}</span>
      </div>
      <div style={styles.track}>
        <div style={{ ...styles.fill, width: `${Math.round(pct * 100)}%` }} />
      </div>
    </div>
  );
}
