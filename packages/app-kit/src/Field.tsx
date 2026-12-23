import { useId, type CSSProperties, type ReactNode } from "react";
import { text } from "./text.js";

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
    <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, ...style }}>
      <label htmlFor={id} style={text.label}>
        {label}
        {optional && " (optional)"}
      </label>
      {children({ id, ...(help ? { "aria-describedby": `${id}-help` } : {}) })}
      {help && (
        <span id={`${id}-help`} style={{ ...text.small, fontSize: 13 }}>
          {help}
        </span>
      )}
    </div>
  );
}
