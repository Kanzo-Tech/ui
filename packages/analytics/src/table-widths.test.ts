import { describe, expect, it } from "vitest";
import { parseTile } from "./dashboard-spec.js";

describe("a table tile's column widths", () => {
  const table = { id: "t", kind: "table", span: 3, columns: ["name", "year"] };

  it("reads a table saved without widths as it was", () => {
    expect(parseTile(table)).toEqual(table);
  });

  it("keeps the widths a reader dragged", () => {
    const sized = { ...table, widths: { name: 240 } };
    expect(parseTile(sized)).toEqual(sized);
  });

  it("refuses a width that is not a positive number", () => {
    expect(() => parseTile({ ...table, widths: { name: 0 } })).toThrow();
  });
});
