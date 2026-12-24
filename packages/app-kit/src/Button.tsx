import type { ComponentProps, CSSProperties, ReactNode } from "react";

/** Every look a button has. What each is for, and what it looks like, is in base.css and docs/ui.md. */
export const looks = ["candle", "candleSmall", "secondary", "compact", "paper", "quiet", "quietWoods", "danger", "tiny", "tinyQuiet", "link", "icon", "bare"] as const;
export type ButtonLook = (typeof looks)[number];

/** `className` places it. For another colour or shape, use another look. */
type Own = { look?: ButtonLook; className?: string | undefined; style?: CSSProperties | undefined; children?: ReactNode };
type Does = Own & { href?: undefined } & Omit<ComponentProps<"button">, keyof Own>;
type Goes = Own & { href: string } & Omit<ComponentProps<"a">, keyof Own | "href">;

/**
 * Anything you press. With `href` it goes somewhere and is a real link (it can
 * be opened in a new tab, and says where it leads); without, it does something
 * and is a button that never submits a form unless told to.
 */
export function Button(props: Does | Goes) {
  if (props.href !== undefined) {
    const { look = "compact", className = "", ...rest } = props;
    return <a {...rest} className={`look-${look} ${className}`} />;
  }
  const { look = "compact", className = "", href: _, type = "button", ...rest } = props;
  return <button {...rest} type={type} className={`look-${look} ${className}`} />;
}
