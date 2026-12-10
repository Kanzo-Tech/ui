import { describe, expect, it } from "vitest";
import type { StatTile } from "./dashboard-spec.js";
import { basisText, statBasis } from "./dashboard-stat.js";

const stat = (patch: Partial<StatTile>): StatTile => ({ id: "s", kind: "stat", measure: { op: "avg", field: "altitude" }, ...patch });

describe("statBasis", () => {
  it("counts a figure's rows against its measure's field, only when asked", () => {
    expect(statBasis(stat({}))).toBeNull();
    expect(statBasis(stat({ showBase: true }))).toBe("altitude");
    expect(statBasis(stat({ showExcluded: true }))).toBe("altitude");
  });

  it("says nothing for a count, which leaves no row out", () => {
    expect(statBasis(stat({ measure: { op: "count" }, showBase: true }))).toBeNull();
    expect(statBasis(stat({ measure: { op: "count", path: "routes" }, showExcluded: true }))).toBeNull();
  });
});

describe("basisText", () => {
  it("writes the rows read of all of them, the rows left out, or both", () => {
    expect(basisText(3218, 3211, { base: true, excluded: false })).toBe(`${(3211).toLocaleString()} of ${(3218).toLocaleString()} rows`);
    expect(basisText(3218, 3211, { base: false, excluded: true })).toBe("7 left out");
    expect(basisText(3218, 3211, { base: true, excluded: true })).toBe(`${(3211).toLocaleString()} of ${(3218).toLocaleString()} rows · 7 left out`);
  });
});
