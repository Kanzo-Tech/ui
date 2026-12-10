import { describe, expect, it } from "vitest";
import { barAt } from "./chart-bar-tip.js";

describe("barAt", () => {
  const centres = [100, 118, 136, 154];

  it("finds the bar whose label is nearest the pointer, within half a step", () => {
    expect(barAt(100, centres)).toBe(0);
    expect(barAt(126, centres)).toBe(1);
    expect(barAt(128, centres)).toBe(2);
    expect(barAt(160, centres)).toBe(3);
  });

  it("finds none off the bars, or when there are none", () => {
    expect(barAt(80, centres)).toBeNull();
    expect(barAt(170, centres)).toBeNull();
    expect(barAt(100, [])).toBeNull();
  });
});
