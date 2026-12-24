import { Selection, clauseInterval, clausePoint, clausePoints, type SelectionClause } from "@uwdata/mosaic-core";
import { Query, eq, isBetween, literal } from "@uwdata/mosaic-sql";
import { connection } from "@kanzo-tech/fixtures";
import { describe, expect, it } from "vitest";
import { clauseAntiJoin, clauseColumns, clauseField, clauseLabel, clauseParts, clauseSemiJoin } from "./clause.js";

const source = { reset() {} };

describe("the clause rule", () => {
  it("builds a semi-join on identity from keys, or from a statement that selects them", () => {
    const ids = clauseSemiJoin("dense_id", [3, 4], { source, label: "Lasso" });
    expect(String(ids.predicate)).toBe(`("dense_id" IN (3, 4))`);
    expect(ids.meta).toEqual({ type: "semijoin", label: "Lasso" });
    expect(ids.value).toEqual([3, 4]);

    const found = Query.select("dst").from("knows").where(eq("src", literal(3)));
    const joined = clauseSemiJoin("dense_id", found, { source });
    expect(String(joined.predicate)).toBe(`("dense_id" IN (SELECT "dst" FROM "knows" WHERE ("src" = 3)))`);
    expect(joined.value).toBe(found);
  });

  it("clears with null and keeps nothing with an empty list, as clausePoints does", () => {
    expect(clauseSemiJoin("dense_id", null, { source }).predicate).toBeNull();
    expect(String(clauseSemiJoin("dense_id", [], { source }).predicate)).toBe("FALSE");
  });

  it("builds an anti-join on identity, which keeps every row but the keys it names, and names the key alone", () => {
    const left = clauseAntiJoin("dense_id", [3, 4], { source, label: "Lasso" });
    expect(String(left.predicate)).toBe(`(NOT ("dense_id" IN (3, 4)))`);
    expect(left.meta).toEqual({ type: "antijoin", label: "Lasso" });
    expect(left.value).toEqual([3, 4]);
    expect(clauseColumns(left.predicate!)).toEqual(["dense_id"]);
    // Clears with null; an empty list leaves nothing out, so it keeps every row.
    expect(clauseAntiJoin("dense_id", null, { source }).predicate).toBeNull();
    expect(String(clauseAntiJoin("dense_id", [], { source }).predicate)).toBe("(NOT FALSE)");
  });

  it("splits a long list of integer keys from one string, keeping the same rows and naming the key alone", () => {
    // Every third of 3,000 rows, past the length where the list becomes one string.
    const keys = Array.from({ length: 1000 }, (_, i) => i * 3).concat(Array.from({ length: 100 }, (_, i) => 3000 + i));
    const kept = clauseSemiJoin("id", keys, { source });
    const left = clauseAntiJoin("id", keys, { source });
    expect(String(kept.predicate)).toMatch(/^\("id" IN \(SELECT unnest\(string_split\('0,3,6,/);
    expect(clauseColumns(kept.predicate!)).toEqual(["id"]);
    expect(clauseColumns(left.predicate!)).toEqual(["id"]);
    expect(kept.value).toBe(keys);
    const count = (where: unknown) =>
      Number((connection.query(`SELECT count(*) AS n FROM range(3100) t(id) WHERE ${String(where)}`) as unknown as { getChild(n: string): { get(i: number): unknown } }).getChild("n").get(0));
    expect(count(kept.predicate)).toBe(1100);
    expect(count(left.predicate)).toBe(2000);
    // Strings are never split: a key may hold the comma.
    const names = keys.map((k) => `a,${k}`);
    expect(String(clauseSemiJoin("name", names, { source }).predicate)).toMatch(/^\("name" IN \('a,0', 'a,3'/);
  });

  it("names the key alone: a subquery's columns are another relation's", () => {
    const found = Query.select("dst").from("knows").where(eq("src", literal(3)));
    expect(clauseColumns(clauseSemiJoin("dense_id", found, { source }).predicate!)).toEqual(["dense_id"]);
    expect(clauseColumns([isBetween("score", [2, 5]), eq("name", literal("Ada")), eq("score", literal(1))])).toEqual([
      "score",
      "name",
    ]);
  });

  it("is retracted where it was published, and exempts its own source when that is a client", () => {
    const selection = Selection.crossfilter();
    let reset = 0;
    const publisher = { reset: () => void reset++ };
    const clause = clauseSemiJoin("dense_id", [1], { source: publisher });
    selection.update(clause);
    expect(selection.clauses).toContain(clause);
    selection.reset([clause]);
    expect(reset).toBe(1);
    expect(clause.clients).toBeUndefined();
  });
});

describe("what a clause says", () => {
  const findings = Query.select("dense_id").from("findings");
  const day = new Date(2026, 9, 5);
  // [what, clause, parts, line] — every column clause shape a chip or a summary is handed.
  const cases: [string, SelectionClause, { field: string; value: string | null }, string][] = [
    ["a point", clausePoint("region", "Saltmere", { source }), { field: "region", value: "Saltmere" }, "region Saltmere"],
    ["a set of one", clausePoints(["beast"], [["harpy"]], { source }), { field: "beast", value: "harpy" }, "beast harpy"],
    ["a set of n", clausePoints(["beast"], [["harpy"], ["wyrm"]], { source }), { field: "beast", value: "2 selected" }, "beast · 2 selected"],
    ["a numeric range", clauseInterval("hour", [6, 13.5], { source }), { field: "hour", value: "6 – 13.5" }, "hour 6 – 13.5"],
    ["a date range", clauseInterval("seen", [day, day], { source }), { field: "seen", value: `${day.toLocaleDateString()} – ${day.toLocaleDateString()}` }, `seen ${day.toLocaleDateString()} – ${day.toLocaleDateString()}`],
    ["a cleared clause", clausePoint("region", undefined, { source }), { field: "region", value: null }, "region"],
  ];

  it.each(cases)("reads %s without the database's quoting", (_, clause, parts, line) => {
    expect(clauseParts(clause)).toEqual(parts);
    expect(clauseLabel(clause)).toBe(line);
  });

  it("names an anti-join by its publisher's label, and counts what it leaves out", () => {
    const left = clauseAntiJoin("dense_id", [3, 4, 5], { source, label: "Lasso" });
    expect(clauseParts(left)).toEqual({ field: "Lasso", value: "3 left out" });
    expect(clauseLabel(left)).toBe("Lasso · 3 left out");
  });

  it("names a semi-join by its publisher's label, and does not count its members", () => {
    const lasso = clauseSemiJoin("dense_id", [3, 4], { source, label: "Lasso" });
    expect(clauseParts(lasso)).toEqual({ field: "Lasso", value: null });
    expect(clauseLabel(lasso)).toBe("Lasso");
    const rule = clauseSemiJoin("dense_id", findings, { source, label: "Missing name" });
    expect(clauseParts(rule)).toEqual({ field: "Missing name", value: null });
    expect(clauseLabel(rule)).toBe("Missing name");
    expect(clauseLabel(clauseSemiJoin("dense_id", findings, { source }))).toBe("dense_id");
  });

  it("names the one column a clause filters, unquoted, and none for a clause over several", () => {
    expect(clauseField(clausePoint("region", "Saltmere", { source }))).toBe("region");
    expect(clauseField(clausePoints(["beast", "region"], [["harpy", "Saltmere"]], { source }))).toBeNull();
  });
});
