import { describe, expect, it } from "vitest";
import { cornersOf, placed, placementOf } from "./placement";

/**
 * The square a bound extent is placed in. What it cannot prove is cosmos.gl's own orientation — that
 * its space is y-up is read off its store's `scalePointY`, and only a live tab shows the map.
 */
describe("placement", () => {
  it("keeps north up: a greater latitude stays a greater y in the square", () => {
    // Madrid and Cape Town as lon/lat.
    const positions = new Float32Array([-3.7, 40.4, 18.4, -33.9]);
    const at = placementOf({ x: -3.7, y: -33.9, w: 22.1, h: 74.3 }, 4096);
    const out = placed(positions, at);
    expect(at.kx).toBeGreaterThan(0);
    expect(at.ky).toBeGreaterThan(0);
    expect(out[1] as number).toBeGreaterThan(out[3] as number);
    expect(out[0] as number).toBeLessThan(out[2] as number);
  });

  it("leaves a vertex with no value unplaced", () => {
    const out = placed(new Float32Array([Number.NaN, 1]), placementOf({ x: 0, y: 0, w: 10, h: 10 }, 4096));
    expect(Number.isNaN(out[0] as number)).toBe(true);
  });

  it("draws a degree of x as long as one of y by default, whatever the canvas's proportions", () => {
    const extent = { x: -10, y: 35, w: 14, h: 9 };
    const map = placementOf(extent, 4096);
    expect(map.kx).toBe(map.ky);
    expect(placementOf(extent, 4096, 1, 4)).toEqual(map);
  });

  it("with free scales, gives the extent the canvas's proportions, centred in the square", () => {
    // Years across, years of pay up: 26 × 8 in a canvas three times as wide as it is tall.
    const extent = { x: 2000, y: 4, w: 26, h: 8 };
    const at = placementOf(extent, 4096, null, 3);
    const [x0, y0, x1, y1] = cornersOf(extent, at) as [number, number, number, number];
    expect((x1 - x0) / (y1 - y0)).toBeCloseTo(3);
    expect((x0 + x1) / 2).toBeCloseTo(at.side / 2);
    expect((y0 + y1) / 2).toBeCloseTo(at.side / 2);
    expect(Math.max(x1 - x0, y1 - y0)).toBeCloseTo(at.side);
  });

  it("with free scales, still scales down past the box, and falls back to equal over a flat extent", () => {
    const at = placementOf({ x: 0, y: 0, w: 1e5, h: 10 }, 4096, null, 2);
    expect(at.side).toBeLessThanOrEqual(4096);
    const flat = placementOf({ x: 0, y: 5, w: 10, h: 0 }, 4096, null, 2);
    expect(flat.kx).toBe(flat.ky);
  });
});
