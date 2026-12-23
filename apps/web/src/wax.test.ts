import { cut, finishedCut } from "@bardcast/app-kit";
import { describe, expect, it } from "vitest";

const talk = (n: number) => Array.from({ length: n }, (_, i) => 0.1 + 0.1 * Math.abs(Math.sin(i)));

describe("the seal an answer makes", () => {
  it("fills as they speak, and cuts over itself after a lap", () => {
    expect(cut(talk(10)).filter((v) => v > 0)).toHaveLength(10);
    expect(cut([])).toEqual(new Array(72).fill(0));
    const long = cut([...talk(72), 0.2]);
    expect(long).toHaveLength(72);
    expect(long[0]).toBe(1);
    expect(long.every((v) => v > 0 && v <= 1)).toBe(true);
  });

  it("goes all the way round for a short answer, and isn't made from a quiet room", () => {
    expect(finishedCut(talk(10))!.every((v) => v > 0)).toBe(true);
    expect(finishedCut(new Array(40).fill(0.004))).toBeNull();
    expect(finishedCut([])).toBeNull();
  });
});
