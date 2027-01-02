import { color, font, on, shadow, shape, wash } from "@bardcast/brand";
import theme from "@bardcast/brand/theme.css?raw";
import { pageWidth } from "@bardcast/app-kit";
import { describe, expect, it } from "vitest";

const inTheme = Object.fromEntries([...theme.matchAll(/^ {2}--([\w-]+): ([^;]+);/gm)].map(([, name, value]) => [name!, value!]));

const under = (prefix: string, values: Record<string, number>) => Object.entries(values).map(([name, n]) => [`${prefix}-${name}`, `${n}px`] as const);

describe("the theme", () => {
  it("has everything code points to", () => {
    const wanted = Object.values({ ...color, ...font, ...wash, ...shadow, ...on }).flatMap((value) => [...value.matchAll(/var\(--([\w-]+)\)/g)].map(([, name]) => name!));
    expect(wanted.length).toBeGreaterThan(20);
    expect(wanted.filter((name) => !(name in inTheme))).toEqual([]);
  });

  it.each([...under("radius", shape.radius), ...under("container", pageWidth)])("%s is the same in classes as in code", (name, value) => {
    expect(inTheme[name]).toBe(value);
  });
});
