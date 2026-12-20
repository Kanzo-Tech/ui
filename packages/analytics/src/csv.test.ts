import { describe, expect, it } from "vitest";
import { toCsv } from "./csv.js";

describe("toCsv", () => {
  it("leads with a byte order mark, then the header and a line per row", () => {
    expect(toCsv(["name", "year"], [{ name: "Curie", year: 1903 }])).toBe("\uFEFFname,year\r\nCurie,1903\r\n");
  });

  it("quotes a cell holding a comma, a quote or a line break, and doubles its quotes", () => {
    const csv = toCsv(["motivation"], [{ motivation: 'for "radiation", jointly' }, { motivation: "two\nlines" }]);
    expect(csv).toBe('\uFEFFmotivation\r\n"for ""radiation"", jointly"\r\n"two\nlines"\r\n');
  });

  it("writes a missing value as an empty cell and a number with every digit", () => {
    expect(toCsv(["a", "b", "c"], [{ a: null, c: 1234567.891 }])).toBe("\uFEFFa,b,c\r\n,,1234567.891\r\n");
  });
});
