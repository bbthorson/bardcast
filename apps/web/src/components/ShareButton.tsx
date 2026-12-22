import type { GroupMessage } from "@bardcast/domain";
import { useState } from "react";
import { styles } from "../ui.js";

/** Sends a link to wherever the party already talks: the phone's own share sheet, or the clipboard without one. */
export function ShareButton({ message }: { message: GroupMessage }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const url = window.location.origin + message.path;
  const canShare = typeof navigator.share === "function";

  async function share() {
    if (canShare) {
      try {
        await navigator.share({ text: message.text, url });
        return;
      } catch (err) {
        // They closed the share sheet.
        if ((err as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${message.text}\n${url}`);
      setState("copied");
    } catch {
      setState("manual");
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
      <button style={styles.compact} onClick={() => void share()}>
        {canShare ? "Share to your group" : "Copy for your group chat"}
      </button>
      {state !== "idle" && (
        <p role="status" style={{ ...styles.muted, fontSize: 14, margin: 0, overflowWrap: "anywhere" }}>
          {state === "copied" ? "Copied. Paste it in your chat." : `Copy this link into your chat: ${url}`}
        </p>
      )}
    </div>
  );
}
