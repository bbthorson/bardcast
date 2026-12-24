import { useId, type CSSProperties, type ReactNode } from "react";

/** A label, the control it names, and any help. `children` gets the props that join them up: spread them on the control. */
export function Field({
  label,
  optional = false,
  help,
  style,
  children,
}: {
  label: ReactNode;
  optional?: boolean;
  /** What to know before filling it in. */
  help?: ReactNode;
  style?: CSSProperties;
  children: (control: { id: string; "aria-describedby"?: string }) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5" style={style}>
      <label htmlFor={id} className="block text-label text-on-dim">
        {label}
        {optional && " (optional)"}
      </label>
      {children({ id, ...(help ? { "aria-describedby": `${id}-help` } : {}) })}
      {help && (
        <span id={`${id}-help`} className="type-small text-note">
          {help}
        </span>
      )}
    </div>
  );
}
