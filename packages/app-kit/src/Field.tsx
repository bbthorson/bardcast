import { useId, type ReactNode } from "react";

/** A label, the control it names, and any help. `children` gets the props that join them up: spread them on the control. */
export function Field({
  label,
  optional = false,
  help,
  className = "",
  children,
}: {
  label: ReactNode;
  optional?: boolean;
  /** What to know before filling it in. */
  help?: ReactNode;
  className?: string;
  children: (control: { id: string; "aria-describedby"?: string }) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="type-label">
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
