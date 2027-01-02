import { looks } from "@bardcast/app-kit";
import baseCss from "@bardcast/app-kit/base.css?raw";
import { on } from "@bardcast/brand";
import theme from "@bardcast/brand/theme.css?raw";
import { describe, expect, it } from "vitest";

/** What WCAG AA asks of ordinary text. */
const READABLE = 4.5;

type Rgba = [number, number, number, number];

/** Every colour in the theme that's a plain value. */
const colors = Object.fromEntries([...theme.matchAll(/^ {2}--color-([\w-]+): (#[0-9a-f]{6});/gm)].map(([, name, value]) => [name!, value!]));
const colorOf = (name: string): string => {
  const value = colors[name];
  if (!value) throw new Error(`The theme has no colour ${name}`);
  return value;
};

function parse(value: string): Rgba {
  const [, name, percent] = /^color-mix\(in srgb, var\(--color-([\w-]+)\) (\d+)%, transparent\)$/.exec(value) ?? [];
  if (name) return [...parse(colorOf(name)).slice(0, 3), Number(percent) / 100] as Rgba;
  if (/^#[0-9a-f]{6}$/.test(value)) return [...[1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)), 1] as Rgba;
  throw new Error(`Can't read the colour ${value}`);
}

const over = ([r, g, b, a]: Rgba, under: Rgba): Rgba => [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a), 1];

function luminance([r, g, b]: Rgba): number {
  const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
}

function contrast(text: string, fill: string, surface: string): number {
  const back = fill === "transparent" ? parse(surface) : over(parse(fill), parse(surface));
  const [a, b] = [luminance(parse(text)), luminance(back)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** `var(--bc-on-text, var(--color-words))` as it comes out on a surface: what the surface sets, or else the default. */
function resolve(value: string, surface: Record<string, string>): string {
  const [, name, fallback] = /^var\((--[\w-]+), var\(--color-([\w-]+)\)\)$/.exec(value) ?? [];
  return name ? (surface[name] ?? colorOf(fallback!)) : value;
}

/** What a colour's name in a class stands for: `on-dim` follows the surface, and the rest are what they are. */
const named: Record<string, string> = {
  transparent: "transparent",
  on: on.text,
  "on-dim": on.dim,
  "on-bad": on.bad,
  "wash-alert": /--color-wash-alert: ([^;]+);/.exec(theme)![1]!,
  ...colors,
};

/** The words and the fill of a button, from its own rule in base.css. */
function colorsOf(look: string): { ink: string; fill: string } {
  const classes = new RegExp(`(?<!,\\n)^  \\.look-${look} \\{\\n    @apply ([^;]+);`, "m").exec(baseCss)?.[1]?.split(" ") ?? [];
  const one = (prefix: string) => {
    const found = classes.flatMap((c) => (c.startsWith(prefix) ? (named[c.slice(prefix.length)] ?? []) : []));
    if (found.length !== 1) throw new Error(`.look-${look} needs one ${prefix} colour in base.css`);
    return found[0]!;
  };
  return { ink: one("text-"), fill: one("bg-") };
}

/** What `surface-sheet` sets for whatever is on it. */
const sheet = Object.fromEntries(
  [.../@utility surface-sheet \{([^}]*)\}/.exec(theme)![1]!.matchAll(/(--bc-on-\w+): var\(--color-([\w-]+)\);/g)].map(([, name, value]) => [name!, colorOf(value!)]),
);

const surfaces = [
  { name: "the ground", fill: colorOf("ground"), sets: {} },
  { name: "the raised ground", fill: colorOf("ground-raised"), sets: {} },
  { name: "a sheet", fill: colorOf("sheet"), sets: sheet },
  { name: "a raised sheet", fill: colorOf("sheet-raised"), sets: sheet },
];

describe.each(surfaces)("on $name", ({ fill, sets }) => {
  it.each(["text", "dim", "good", "bad"] as const)("%s can be read", (role) => {
    expect(contrast(resolve(on[role], sets), "transparent", fill)).toBeGreaterThanOrEqual(READABLE);
  });

  // `icon` and `bare` take the colours around them, checked above.
  it.each(looks.filter((look) => look !== "icon" && look !== "bare"))("a %s button can be read", (look) => {
    const { ink, fill: background } = colorsOf(look);
    expect(contrast(resolve(ink, sets), resolve(background, sets), fill)).toBeGreaterThanOrEqual(READABLE);
  });
});
