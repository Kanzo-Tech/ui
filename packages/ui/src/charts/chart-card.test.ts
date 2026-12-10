import { describe, expect, it } from "vitest";
import { barLabel, barsShown, labelBand, orderBars, WHOLE } from "./chart-card.js";
import type { ChartTile } from "./dashboard-spec.js";
import type { FieldStat } from "./field-stats.js";

describe("a bar chart's bars", () => {
  const ranked = ["b", "c", "a10", "a2"];

  it("are drawn highest first unless ordered otherwise: lowest first, or by their own value", () => {
    expect(orderBars(ranked, undefined)).toEqual(ranked);
    expect(orderBars(ranked, { by: "value", dir: "desc" })).toEqual(ranked);
    expect(orderBars(ranked, { by: "value", dir: "asc" })).toEqual(["a2", "a10", "c", "b"]);
    expect(orderBars(ranked, { by: "label", dir: "asc" })).toEqual(["a2", "a10", "b", "c"]);
    expect(orderBars(ranked, { by: "label", dir: "desc" })).toEqual(["c", "b", "a10", "a2"]);
  });

  it("say how many of the field's values they show, the dozen by default", () => {
    const fields = [{ name: "code", distinct: 3198 }] as unknown as FieldStat[];
    const bars = { id: "c", kind: "chart", span: 1, type: "bar", x: "code", y: { op: "count" } } as ChartTile;
    expect(barsShown(bars, fields)).toBe(`12 of ${(3198).toLocaleString()} values`);
    expect(barsShown({ ...bars, top: 1000 }, fields)).toBe(`${(1000).toLocaleString()} of ${(3198).toLocaleString()} values`);
    expect(barsShown({ ...bars, type: "line" }, fields)).toBeNull();
  });
});

/** The ticks Plot draws for a domain, as `inclusiveRange` asks the interval for them. */
const ticks = (lo: number, hi: number) => WHOLE.range(lo, WHOLE.offset(WHOLE.floor(hi)));

describe("a count's axis", () => {
  it("ticks whole numbers only, from 0: no 0.5 on a count of 2", () => {
    expect(ticks(0, 2)).toEqual([0, 1, 2]);
    expect(ticks(0, 12)).toEqual([0, 2, 4, 6, 8, 10, 12]);
    expect(ticks(0, 1234)).toEqual([0, 200, 400, 600, 800, 1000, 1200]);
  });
});

describe("a bar chart's label band", () => {
  it("fits a label before it cuts one", () => {
    expect(barLabel("Univ. of California")).toBe("Univ. of California");
    expect(barLabel("University of Cambridge")).toBe("University of Cambridge");
    expect(labelBand(["MIT", "University of Cambridge"])).toBe(12 + 6.5 * 23);
  });

  it("cuts only past its most, and stops growing there", () => {
    const long = "Max Planck Institute for Solid State Research";
    expect(barLabel(long)).toBe(`${long.slice(0, 27)}…`);
    expect(labelBand([long])).toBe(12 + 6.5 * 28);
  });
});
