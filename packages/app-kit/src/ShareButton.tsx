import type { GroupMessage } from "@bardcast/domain";
import { useState, type CSSProperties } from "react";
import { Button, type ButtonLook } from "./Button.js";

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
    <div className="flex flex-col items-start gap-2" style={style}>
      <Button {...(look ? { look } : {})} onClick={() => void share()}>
        {canShare ? "Share to your group" : "Copy for your group chat"}
      </Button>
      {state !== "idle" && (
        <p role="status" className="type-small wrap-anywhere">
          {state === "copied" ? "Copied. Paste it in your chat." : `Copy this link into your chat: ${url}`}
        </p>
      )}
    </div>
  );
}
