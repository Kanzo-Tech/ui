import { describe, expect, it } from "vitest";
import { verify } from "../task/index.js";
import { ask, questionOf, type AskInput, type AskSpec } from "./ask.js";
import { specOf, type AskReading } from "./ask-reading.js";
import { NOBEL, NOBEL_ENGINE } from "../testing/nobel.js";

const reading = (r: Partial<AskReading>): AskReading => ({ reading: "", answer: "number", measure: { agg: "count", of: "Laureate" }, group: null, show: null, filters: [], top: null, ...r });
const input: AskInput = { question: "?", graph: NOBEL, engine: NOBEL_ENGINE };

describe("specOf", () => {
  it("makes two comparisons of one field one range, said without a far end", () => {
    const read = specOf(reading({ filters: [{ field: "Laureate.birthday", op: ">=", value: "1990" }, { field: "Laureate.birthday", op: "<=", value: "1999" }] }), NOBEL);
    const spec = (read as { spec: AskSpec }).spec;
    expect(spec.where).toEqual([{ field: "laureate.birthday", between: ["1990-01-01", "1999-12-31"] }]);
    expect(questionOf(spec)).toBe("How many laureates are there, where birthday is 1990-01-01–1999-12-31?");
    const since = specOf(reading({ filters: [{ field: "Laureate.birthday", op: ">=", value: "1990" }] }), NOBEL) as { spec: AskSpec };
    expect(questionOf(since.spec)).toBe("How many laureates are there, where birthday is from 1990-01-01?");
  });

  it("makes a count of one type with a value pinned a pattern of one vertex", () => {
    expect(specOf(reading({ filters: [{ is: "Laureate.gender=female" }] }), NOBEL)).toEqual({
      spec: { match: [{ as: "laureate", type: "Laureate" }], where: [{ field: "laureate.gender", in: ["female"] }], show: { kind: "stat", measure: { op: "count" } } },
    });
  });

  it("reaches a type the reading names along the one shortest path, which the oracles accept", async () => {
    const read = specOf(reading({ answer: "list", show: "Laureate.name", filters: [{ is: "Category.name=Chemistry" }] }), NOBEL);
    expect(read).toMatchObject({
      spec: {
        match: [{ as: "laureate", type: "Laureate" }, { edge: "laureate", direction: "in" }, { as: "laureateAward", type: "LaureateAward" }, { edge: "category", direction: "out" }, { as: "category", type: "Category" }],
        where: [{ field: "category.name", in: ["Chemistry"] }],
        show: { kind: "table", columns: ["laureate.name"] },
      },
    });
    expect(await verify(ask, (read as { spec: never }).spec, input)).toEqual({ ok: true });
  });

  it("meets two branches at the measured type, and counts it by name", async () => {
    const read = specOf(reading({ answer: "breakdown", group: "Category.name", filters: [{ is: "Country.name=Japan" }] }), NOBEL);
    expect(read).toMatchObject({ spec: { show: { kind: "chart", x: "category.name", y: { op: "count", variable: "laureate" } } } });
    const { match } = (read as unknown as { spec: { match: { type?: string }[] } }).spec;
    expect(match.filter((_, i) => i % 2 === 0).map((v) => v.type)).toEqual(["Category", "LaureateAward", "Laureate", "Country"]);
    expect(await verify(ask, (read as { spec: never }).spec, input)).toEqual({ ok: true });
  });

  it("asks the person when a type is reached two shortest ways, one spec per way", () => {
    // An award reaches a country through its laureate's birthplace and through its university's.
    const read = specOf(reading({ measure: { agg: "count", of: "LaureateAward" }, filters: [{ is: "Country.name=Japan" }] }), NOBEL);
    expect("ways" in read && read.ways.map((s) => s.match.flatMap((e) => ("edge" in e ? [e.edge] : [])))).toEqual([
      ["laureate", "birthPlace"],
      ["university", "addressCountry"],
    ]);
  });

  it("reads a year on a date as the whole year, and refuses what the graph does not hold, for the model to mend", () => {
    expect(specOf(reading({ filters: [{ field: "Laureate.birthday", op: "=", value: "1950" }] }), NOBEL)).toMatchObject({
      spec: { where: [{ field: "laureate.birthday", between: ["1950-01-01", "1950-12-31"] }] },
    });
    expect(specOf(reading({ filters: [{ field: "Laureate.birthday", op: "<", value: "1950" }] }), NOBEL)).toMatchObject({
      spec: { where: [{ field: "laureate.birthday", between: ["0001-01-01", "1949-12-31"] }] },
    });
    // A whole number compared strictly moves by one.
    expect(specOf(reading({ measure: { agg: "count", of: "LaureateAward" }, filters: [{ field: "LaureateAward.date", op: ">", value: "2001" }] }), NOBEL)).toMatchObject({
      spec: { where: [{ field: "laureateAward.date", between: [2002, Number.MAX_SAFE_INTEGER] }] },
    });
    expect(specOf(reading({ measure: { agg: "count", of: "Planet" } }), NOBEL)).toEqual({ wrong: expect.stringMatching(/Planet is not a type/) });
    expect(specOf(reading({ answer: "breakdown" }), NOBEL)).toEqual({ wrong: expect.stringMatching(/group/) });
  });
});
