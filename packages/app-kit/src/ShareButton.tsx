import { color } from "@bardcast/brand";
import type { GroupMessage } from "@bardcast/domain";
import { useState, type CSSProperties } from "react";

/**
 * Sends a link to wherever the party already talks: the device's own share
 * sheet, or the clipboard without one. Each app brings its own button.
 */
export function ShareButton({ message, buttonStyle, style }: { message: GroupMessage; buttonStyle: CSSProperties; style?: CSSProperties }) {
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
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, ...style }}>
      <button type="button" style={buttonStyle} onClick={() => void share()}>
        {canShare ? "Share to your group" : "Copy for your group chat"}
      </button>
      {state !== "idle" && (
        <p role="status" style={{ color: color.chalkDim, fontSize: 14, lineHeight: 1.45, margin: 0, overflowWrap: "anywhere" }}>
          {state === "copied" ? "Copied. Paste it in your chat." : `Copy this link into your chat: ${url}`}
        </p>
      )}
    </div>
  );
}
