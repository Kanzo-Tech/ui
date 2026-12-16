import { describe, expect, it } from "vitest";
import { searchPredicate, type TableSearchValue } from "./table-search.js";

const search = (patch: Partial<TableSearchValue>): TableSearchValue => ({ column: "name", op: "contains", value: "", to: "", ...patch });

describe("a table's search as a WHERE condition", () => {
  it("asks for nothing until something is typed", () => {
    expect(searchPredicate(null)).toBeNull();
    expect(searchPredicate(search({ value: "  " }))).toBeNull();
    expect(searchPredicate(search({ column: "year", op: "eq", value: "abc" }))).toBeNull();
    expect(searchPredicate(search({ column: "year", op: "between", value: "1900" }))).toBeNull();
  });

  it("matches text that contains what is typed, as a literal", () => {
    const sql = String(searchPredicate(search({ value: "Curie' OR 1=1" }))).toLowerCase();
    expect(sql).toContain("name");
    expect(sql).toContain("curie'' or 1=1");
  });

  it("compares a number, reading a decimal comma as a point", () => {
    expect(String(searchPredicate(search({ column: "share", op: "eq", value: "0,5" })))).toContain("0.5");
    expect(String(searchPredicate(search({ column: "year", op: "gt", value: "1900" })))).toMatch(/"year" > 1900/);
    expect(String(searchPredicate(search({ column: "year", op: "lt", value: "1900" })))).toMatch(/"year" < 1900/);
  });

  it("orders the ends of a range, and finds the empty cells", () => {
    expect(String(searchPredicate(search({ column: "year", op: "between", value: "2000", to: "1900" })))).toMatch(/1900.*2000/);
    expect(String(searchPredicate(search({ column: "year", op: "empty" })))).toMatch(/NOT/i);
  });
});
