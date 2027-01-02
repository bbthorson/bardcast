import { Button } from "@bardcast/app-kit";
import type { ReactNode, Ref } from "react";

/**
 * Where they talk from: always at the bottom, with the wax last in it, so nothing
 * above it can move it. A campaign's chat and making a character both use it.
 */
export function Dock({ ref, above, children }: { ref?: Ref<HTMLElement> | undefined; /** Stands on top of it, and lets taps through. */ above?: ReactNode; children: ReactNode }) {
  return (
    <section ref={ref} aria-label="Talk" className="pointer-events-none sticky bottom-0 z-2 flex flex-col">
      {above}
      <div className="surface-ground pointer-events-auto flex flex-col gap-2 border-t border-ground-line pt-2.5 bc-talk">{children}</div>
    </section>
  );
}

/** One of the choices over the wax. Without `onClick` there's nothing else to choose. */
export function Pick({ on, onClick, children }: { on: boolean; onClick?: () => void; children: ReactNode }) {
  const look = `min-h-11 flex-none rounded-bubble px-3.5 text-label ${on ? "bg-words text-ground" : "border border-ground-faint text-words"}`;
  if (!onClick) return <span className={`inline-flex items-center text-shadow-none ${look}`}>{children}</span>;
  return (
    <Button look="bare" aria-pressed={on} onClick={onClick} className={look}>
      {children}
    </Button>
  );
}

/** One thing about how the chat works, said once (packages/domain/src/lessons.ts). */
export function Lesson({ children }: { children: ReactNode }) {
  return <p className="mx-4 border-b border-ground-line pb-2 text-label text-pretty">{children}</p>;
}
