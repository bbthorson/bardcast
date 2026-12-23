import type { ReactNode } from "react";
import { styles } from "./styles.js";

/** One job in the console, on a sheet of its own: what it is, a line about it, and what can be done to all of it. */
export function Panel({ title, note, aside, children }: { title: ReactNode; note?: ReactNode; aside?: ReactNode; children?: ReactNode }) {
  return (
    <section style={styles.panel}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 16, marginBottom: children ? 18 : 0 }}>
        <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: 6 }}>
          <h2 style={styles.h2}>{title}</h2>
          {note && <p style={styles.muted}>{note}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}
