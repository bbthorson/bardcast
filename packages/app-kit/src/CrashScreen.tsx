import { Component, type ReactNode } from "react";
import { Button } from "./Button.js";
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
      <main role="alert" className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-felt p-6 text-center font-ui text-chalk">
        <h1 className="font-display text-title">Something went wrong</h1>
        <p className="max-w-95 leading-normal text-chalk-dim">This page stopped working. Anything you already sent is saved. Reload to carry on.</p>
        <Button look="candle" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </main>
    );
  }
}
