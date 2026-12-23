import { describe, expect, it } from "vitest";
import { barLabel, barsShown, compact, labelBand, orderBars, valueFormat, valueScale, WHOLE } from "./chart-card.js";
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
    // A count the statistics do not state is 0: unknown, so nothing is said of it.
    expect(barsShown({ ...bars, x: "unstated" }, [{ name: "unstated", distinct: 0 }] as unknown as FieldStat[])).toBeNull();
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

describe("a chart's value axis", () => {
  const bars = { id: "c", kind: "chart", span: 1, type: "bar", x: "code", y: { op: "count" } } as ChartTile;
  const line = { ...bars, type: "line", x: "when", y: { op: "avg", field: "fare" } } as ChartTile;
  const sql = (value: unknown) => String(value);

  it("writes its numbers as the card says, a count whole by default", () => {
    expect(valueFormat(bars)(1234)).toBe((1234).toLocaleString());
    expect(valueFormat(line)(2.345)).toBe((2.345).toLocaleString(undefined, { maximumFractionDigits: 2 }));
    expect(valueFormat({ ...line, format: "decimal" })(2)).toBe((2).toLocaleString(undefined, { minimumFractionDigits: 2 }));
    expect(valueFormat({ ...line, format: "percent" })(0.25)).toBe((0.25).toLocaleString(undefined, { style: "percent" }));
    expect(valueFormat({ ...line, format: "integer" })(2.6)).toBe((3).toLocaleString());
  });

  it("takes both ends as its domain, held at the edge for a bar and cut for a line", () => {
    expect(valueScale({ ...bars, min: 10, max: 90 }).axis).toMatchObject({ domain: [10, 90], clamp: true });
    expect(valueScale({ ...bars, min: 10, max: 90 }).base).toBe(10);
    expect(valueScale({ ...bars, max: 90 }).axis).toMatchObject({ domain: [0, 90], clamp: true });
    const both = valueScale({ ...line, min: 1, max: 5 });
    expect(both.axis).toMatchObject({ domain: [1, 5] });
    expect(both.clip).toBe(true);
  });

  it("holds its values at a single end, so the data sets the other", () => {
    expect(sql(valueScale({ ...line, min: 3 }).value("fare"))).toMatch(/greatest\("fare", 3\)/);
    expect(sql(valueScale({ ...line, max: 3 }).value("fare"))).toMatch(/least\("fare", 3\)/);
    const from = valueScale({ ...bars, min: 3 });
    expect(from.base).toBe(3);
    expect(sql(from.value("n"))).toMatch(/greatest\("n", 3\)/);
    expect(valueScale(line).value("fare")).toBe("fare");
  });

  it("reads a scatter's unset end off its field", () => {
    const dots = { ...bars, type: "dot", x: "lat", y: { op: "value", field: "alt" }, min: 0 } as ChartTile;
    const field = { name: "alt", min: -50, max: 4000 } as FieldStat;
    expect(valueScale(dots, field).axis).toMatchObject({ domain: [0, 4000] });
  });

  it("starts a bar at 1 on a log scale and leaves a line's 0 out", () => {
    const log = valueScale({ ...bars, scale: "log" });
    expect(log.axis).toMatchObject({ scale: "log" });
    expect(log.axis).not.toHaveProperty("ticks");
    expect(log.base).toBe(1);
    expect(sql(valueScale({ ...line, scale: "log" }).value("fare"))).toMatch(/case when "fare" > 0 then "fare" end/);
  });

  it("writes a share as a percent, and spans it to 1 from a minimum without holding it in SQL", () => {
    const share = { ...bars, showAs: "percentOfTotal" } as ChartTile;
    expect(valueFormat(share)(0.125)).toBe((0.125).toLocaleString(undefined, { style: "percent", maximumFractionDigits: 1 }));
    // One row in thousands is still there: 0.0311%, not 0%.
    expect(valueFormat(share)(1 / 3218)).toBe((1 / 3218).toLocaleString(undefined, { style: "percent", maximumSignificantDigits: 3 }));
    expect(valueScale(share).axis).toMatchObject({ tickFormat: "~%" });
    expect(valueScale(share).axis).not.toHaveProperty("ticks");
    const from = valueScale({ ...share, min: 0.1 });
    expect(from.axis).toMatchObject({ domain: [0.1, 1], clamp: true });
    expect(from.value("n")).toBe("n");
  });

  it("ticks a count whole, and any other number as its format says", () => {
    expect(valueScale(bars).axis).toMatchObject({ ticks: WHOLE, tickFormat: compact });
    expect(valueScale({ ...bars, format: "percent" }).axis).toMatchObject({ tickFormat: "~%" });
    expect(valueScale(line).axis).not.toHaveProperty("tickFormat");
  });

  it("writes a whole tick short from a thousand up, so a narrow axis does not run them together", () => {
    expect(compact(500)).toBe((500).toLocaleString());
    expect(compact(20_000)).toBe((20_000).toLocaleString(undefined, { notation: "compact" }));
    expect(compact(1_500)).toBe((1_500).toLocaleString(undefined, { notation: "compact", maximumFractionDigits: 1 }));
    expect(compact(20_000).length).toBeLessThan("20,000".length);
  });
});
