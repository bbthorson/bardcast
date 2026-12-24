import type { ReactNode } from "react";

/** One job in the console, on a sheet of its own: what it is, a line about it, and what can be done to all of it. */
export function Panel({ title, note, aside, children }: { title: ReactNode; note?: ReactNode; aside?: ReactNode; children?: ReactNode }) {
  return (
    <section className="card mt-6 p-[clamp(--spacing(4),3vw,--spacing(6))]">
      <div className={`flex flex-wrap items-start justify-between gap-4 ${children ? "mb-4.5" : "mb-0"}`}>
        <div className="flex grow basis-80 flex-col gap-1.5">
          <h2 className="type-h2">{title}</h2>
          {note && <p className="type-muted">{note}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}
