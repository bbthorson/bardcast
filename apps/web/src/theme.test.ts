import { color, font, shadow, shape, wash } from "@bardcast/brand";
import theme from "@bardcast/brand/theme.css?raw";
import { pageWidth, text } from "@bardcast/app-kit";
import { describe, expect, it } from "vitest";

/** Every `--name: value` in the theme, without its spaces and capitals. */
const plain = (value: string) => value.replace(/\s+/g, "").replaceAll("'", '"').toLowerCase();
const inTheme = Object.fromEntries([...theme.matchAll(/^ {2}--([\w-]+): ([^;]+);/gm)].map(([, name, value]) => [name!, plain(value!)]));
const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const under = (prefix: string, values: Record<string, string>) => Object.entries(values).map(([name, value]) => [`${prefix}-${kebab(name)}`, plain(value)] as const);
const px = (values: Record<string, number>) => Object.fromEntries(Object.entries(values).map(([name, n]) => [name, `${n}px`]));
const { text: woods, ...cast } = shadow;
const { scrim: _, ...washes } = wash;
const { h1, h2, h3, lede, muted: body, small, meta } = text;

const inCode = [
  ...under("color", { ...color }),
  ...under("color-wash", washes),
  ...under("font", { ...font }),
  ...under("radius", px(shape.radius)),
  ...under("shadow", cast),
  ...under("text-shadow", { woods }),
  ...under("container", px(pageWidth)),
  ...under("text", px({ h1: h1.fontSize, h2: h2.fontSize, h3: h3.fontSize, lede: lede.fontSize, body: body.fontSize, small: small.fontSize, meta: meta.fontSize })),
];

describe("the theme", () => {
  it.each(inCode)("%s is the same in classes as in code", (name, value) => {
    expect(inTheme[name]).toBe(value);
  });

  it("has no colour that code doesn't", () => {
    const known = new Set<string>(inCode.map(([name]) => name));
    expect(Object.keys(inTheme).filter((name) => name.startsWith("color-") && !name.startsWith("color-on") && !known.has(name))).toEqual([]);
  });
});
