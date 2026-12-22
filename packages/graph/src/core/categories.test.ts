import { describe, expect, it } from "vitest";
import { labelOf } from "./categories";

describe("a column's label", () => {
  it("is its name in words, camelCase and snake_case alike, an acronym as written", () => {
    expect(["dwellings", "touristDwellings", "tourist_dwellings", "rent-index", "ineAsterisk", "sourceURL", "HTMLParser", "x"].map(labelOf)).toEqual([
      "Dwellings",
      "Tourist dwellings",
      "Tourist dwellings",
      "Rent index",
      "Ine asterisk",
      "Source URL",
      "HTML parser",
      "X",
    ]);
  });
});
