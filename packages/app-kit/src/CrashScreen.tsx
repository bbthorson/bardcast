import { color, font, shape } from "@bardcast/brand";
import { Component, type ReactNode } from "react";
import { reportAppFailure } from "./failures.js";

/** Without this, a crash while drawing leaves a blank page. */
export class CrashScreen extends Component<{ children: ReactNode }, { crashed: boolean }> {
  override state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  override componentDidCatch(err: unknown) {
    reportAppFailure("app", err);
  }

  override render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <main role="alert" style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 24, textAlign: "center", background: color.felt, color: color.chalk, fontFamily: font.ui }}>
        <h1 style={{ fontFamily: font.display, fontWeight: 400, fontSize: 28, margin: 0 }}>Something went wrong</h1>
        <p style={{ color: color.chalkDim, margin: 0, maxWidth: 380, lineHeight: 1.5 }}>This page stopped working. Anything you already sent is saved. Reload to carry on.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 48, padding: "0 32px", border: 0, clipPath: shape.bevel(12), background: color.candle, color: color.felt, font: "inherit", fontWeight: 600, cursor: "pointer" }}>
          Reload
        </button>
      </main>
    );
  }
}
