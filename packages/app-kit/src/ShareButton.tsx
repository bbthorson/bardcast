import type { GroupMessage } from "@bardcast/domain";
import { useState, type CSSProperties } from "react";
import { Button, type ButtonLook } from "./Button.js";
import { text } from "./text.js";

/**
 * Sends a link to wherever the party already talks: the device's own share
 * sheet, or the clipboard without one.
 */
export function ShareButton({ message, look, style }: { message: GroupMessage; look?: ButtonLook; style?: CSSProperties }) {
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
      <Button {...(look ? { look } : {})} onClick={() => void share()}>
        {canShare ? "Share to your group" : "Copy for your group chat"}
      </Button>
      {state !== "idle" && (
        <p role="status" style={{ ...text.small, overflowWrap: "anywhere" }}>
          {state === "copied" ? "Copied. Paste it in your chat." : `Copy this link into your chat: ${url}`}
        </p>
      )}
    </div>
  );
}
