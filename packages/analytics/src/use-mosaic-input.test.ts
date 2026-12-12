import { and } from "@kanzo-tech/mosaic";
import { describe, expect, it } from "vitest";
import { facetInput, searchInput, sliderInput } from "./use-mosaic-input.js";

/** The Mosaic half of each input, read with no DOM: the lookup it asks and the clause it publishes. */
const lookup = { table: "sightings", column: "region" };
const source = {} as never;
const unfiltered = and();

describe("an input's Mosaic half", () => {
  it("a facet asks the most frequent values, one past its cap, and publishes points", () => {
    const spec = facetInput(lookup, "region", { limit: 50, multiple: true });
    const sql = String(spec.build(unfiltered));
    expect(sql).toContain('count(*) AS "count"');
    expect(sql).toContain("LIMIT 51");
    expect(spec.clause(source, ["North"]).value).toEqual([["North"]]);
    // Nothing ticked is no clause, not an empty one.
    expect(spec.clause(source, []).value).toBeUndefined();
  });

  it("a search asks distinct values and publishes a match", () => {
    const spec = searchInput(lookup, "region", { limit: 100, method: "prefix", caseSensitive: false });
    expect(String(spec.build(unfiltered))).toContain("SELECT DISTINCT");
    expect(String(spec.clause(source, "No").predicate)).toContain("starts_with");
  });

  it("a slider asks the extent and publishes an interval", () => {
    const spec = sliderInput({ table: "sightings", column: "year" }, "year", { select: "interval", pixelSize: { current: 1 } });
    expect(String(spec.build(unfiltered))).toMatch(/min\("year"\).*max\("year"\)/);
    expect(String(spec.clause(source, [1950, 1960]).predicate)).toContain("BETWEEN 1950 AND 1960");
  });

  it("asks nothing when its values are given", () => {
    expect(facetInput(null, "region", { limit: 50, multiple: true }).build(unfiltered)).toBeNull();
  });
});
