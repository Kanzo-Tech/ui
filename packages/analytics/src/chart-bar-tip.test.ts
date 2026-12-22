import { describe, expect, it } from "vitest";
import { barAt, tipPlace } from "./chart-bar-tip.js";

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

describe("tipPlace", () => {
  const frame = { width: 300, height: 200 };

  it("puts the box below and right of the pointer in the frame's top left", () => {
    expect(tipPlace({ ...frame, x: 40, y: 30 })).toEqual({ left: 52, top: 42 });
  });

  it("flips it to the pointer's other side near the right or bottom edge, so it stays inside", () => {
    expect(tipPlace({ ...frame, x: 280, y: 30 })).toEqual({ right: 32, top: 42 });
    expect(tipPlace({ ...frame, x: 280, y: 190 })).toEqual({ right: 32, bottom: 22 });
  });
});
