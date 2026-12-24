import { looks } from "@bardcast/app-kit";
import baseCss from "@bardcast/app-kit/base.css?raw";
import { color, on, wash } from "@bardcast/brand";
import theme from "@bardcast/brand/theme.css?raw";
import { describe, expect, it } from "vitest";

/** What WCAG AA asks of ordinary text. */
const READABLE = 4.5;

type Rgba = [number, number, number, number];

function parse(value: string): Rgba {
  if (/^#[0-9a-f]{6}$/i.test(value)) return [...[1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)), 1] as Rgba;
  const parts = /^rgba\(([^)]+)\)$/.exec(value)?.[1]?.split(",").map(Number);
  if (parts?.length !== 4) throw new Error(`Can't read the colour ${value}`);
  return parts as Rgba;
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

/** `var(--bc-on-text, #ECE7DB)` as it comes out on a surface: what the surface sets, or else the default. */
function resolve(value: string, surface: Record<string, string>): string {
  const [, name, fallback] = /^var\((--[\w-]+), (.+)\)$/.exec(value) ?? [];
  return name ? (surface[name] ?? fallback!) : value;
}

/** What a colour's name in a class stands for: `on-dim` follows the surface, and the rest are what they are. */
const named: Record<string, string> = {
  transparent: "transparent",
  on: on.text,
  "on-dim": on.dim,
  "on-bad": on.bad,
  "wash-hearth": wash.hearth,
  ...Object.fromEntries(Object.entries(color).map(([name, value]) => [name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), value])),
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

/** What `surface-vellum` sets for whatever is on it. */
const vellum = Object.fromEntries(
  [.../@utility surface-vellum \{([^}]*)\}/.exec(theme)![1]!.matchAll(/(--bc-on-\w+): var\(--color-([\w-]+)\);/g)].map(([, name, value]) => [name!, named[value!]!]),
);

const surfaces = [
  { name: "felt", fill: color.felt, sets: {} },
  { name: "raised felt", fill: color.feltRaised, sets: {} },
  { name: "vellum", fill: color.vellum, sets: vellum },
  { name: "raised vellum", fill: color.vellumRaised, sets: vellum },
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
