import { wash } from "@bardcast/brand";
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";

/**
 * Something over the page until it's dealt with. Render it to open it. It's the
 * browser's own dialog: focus stays inside and goes back where it was, and
 * Escape or a press beside it closes it.
 */
export function Dialog({ label, onClose, className = "", style, children }: { label: string; onClose: () => void; className?: string; style?: CSSProperties; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    // Closed, not just removed, so the browser puts focus back.
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`bc-dialog ${className}`}
      aria-label={label}
      onClose={() => {
        // Not when React only took it down and put it straight back.
        if (!dialog.current?.open) onClose();
      }}
      // Its contents fill it, so a press on the element itself is a press beside it.
      onMouseDown={(e) => {
        if (e.target === dialog.current) onClose();
      }}
      style={{ "--bc-scrim": wash.behind, ...style } as CSSProperties}
    >
      {children}
    </dialog>
  );
}
