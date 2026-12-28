import { clausePoints, crossfilterOver, onRelation, relationOver } from "@kanzo-tech/mosaic";
import { describe, expect, it } from "vitest";
import { runTask } from "../task/index.js";
import { askOffers } from "./ask-chat.js";
import { ask, askAlternatives, askAnswer, askSchema, askValues, found, link, questionOf, type AskInput, type AskSpec, typeWords } from "./ask.js";
import { NOBEL, NOBEL_ENGINE, asking } from "../testing/nobel.js";

const input = (question: string, extra: Partial<AskInput> = {}): AskInput => ({ question, graph: NOBEL, engine: NOBEL_ENGINE, ...extra });

const award = { as: "award", type: "LaureateAward" } as const;
const university = { as: "university", type: "University" } as const;
const PRIZES_BY_UNIVERSITY = [award, { edge: "university", direction: "out" }, university] as const;
const byUniversity: AskSpec = { match: PRIZES_BY_UNIVERSITY, show: { kind: "chart", type: "bar", x: "university.name", y: { op: "count" } } };

describe("typeWords", () => {
  it("counts a type named in the plural as it is named, and pluralises the rest", () => {
    expect(["Stations", "Laureate", "LaureateAward", "Country", "Class", "Bus"].map(typeWords)).toEqual([
      "stations",
      "laureates",
      "laureate awards",
      "countries",
      "classes",
      "buses",
    ]);
  });
});

describe("link", () => {
  it("offers the types the question names, and their neighbours", async () => {
    const { types } = await link(input("Which universities won the most prizes?"));
    // In the graph's order: a university's country, the university, its prizes.
    expect(types).toEqual(["Country", "University", "LaureateAward"]);
  });

  it("finds a type by a value the graph answers for it, and keeps what the page's chips are on", async () => {
    const { types, values } = await link(input("And the female ones?", { under: [["Category"]] }));
    expect(values["Laureate.gender"]).toContain("female");
    expect(types).toContain("Laureate");
    expect(types).toContain("Category");
  });

  it("offers every type to a question that names none", async () => {
    expect((await link(input("What is going on?"))).types).toHaveLength(NOBEL.vertexTypes.length);
  });
});

describe("found", () => {
  it("finds a value the commonest few leave out, with the words it was found by", async () => {
    const values = await found(input("How many laureates were born in Japan?"));
    expect(values).toContainEqual({ type: "Country", property: "name", value: "Japan", words: "japan", how: "whole" });
  });

  it("finds a value by a run of words, split as the value is, and a misspelling", async () => {
    const atoms = (vs: Awaited<ReturnType<typeof found>>) => vs.map((f) => `${f.type}.${f.property}=${f.value}:${f.how}`);
    expect(atoms(await found(input("Who won Economic Sciences?")))).toContain("Category.name=Economic Sciences:whole");
    expect(atoms(await found(input("Prizes in Chemestry")))).toContain("Category.name=Chemistry:alike");
    expect(atoms(await found(input("Laureates of Associated Universities Inc")))).toContain("University.name=Associated Universities Inc.:whole");
  });

  it("never finds a value the question names only in part", async () => {
    // *Universities* is a word of *Associated Universities Inc.*, and a word is not the value.
    expect((await found(input("Universities in Zurich"))).map((f) => f.value)).not.toContain("Associated Universities Inc.");
    expect((await found(input("Laureates from Stanford"))).filter((f) => f.type === "University")).toEqual([]);
  });

  it("offers what it found beside the types, so the model reads it", async () => {
    const asked = input("How many laureates were born in Japan?");
    const context = await link(asked);
    expect(context.types).toContain("Country");
    expect(ask.prompt(asked, context)).toContain('- Country.name = "Japan" (named «japan»)');
  });
});

describe("the ask schema", () => {
  it("holds the object at its root, the types and edges in reach as enums, and a field as a variable and a property", async () => {
    // Anthropic's and OpenAI's tool inputs refuse a root `anyOf`: the spec is a property.
    const schema = askSchema(await link(input("Which universities won the most prizes?")), NOBEL) as {
      type: string;
      required: string[];
      properties: { spec: { properties: { match: { items: { anyOf: { properties: Record<string, { enum?: string[] }> }[] } }; where: { items: { anyOf: { properties: { field: { pattern: string } } }[] } } } } };
    };
    expect(schema).toMatchObject({ type: "object", required: ["spec"] });
    const [vertex, edge] = schema.properties.spec.properties.match.items.anyOf;
    expect(vertex!.properties.type!.enum).toEqual(expect.arrayContaining(["LaureateAward", "University", "Country"]));
    expect(edge!.properties.edge!.enum).toEqual(expect.arrayContaining(["university", "addressCountry"]));
    const field = new RegExp(schema.properties.spec.properties.where.items.anyOf[0]!.properties.field.pattern);
    expect(field.test("university.name")).toBe(true);
    expect(field.test("University.name")).toBe(false);
    expect(field.test("name")).toBe(false);
  });
});

describe("the ask Task", () => {
  it("reads the spec out of the object the model writes", async () => {
    const asked = input("Which universities won the most prizes?");
    const output = ask.output!(asked, await link(asked)) as { validate: (v: unknown) => Promise<unknown> | unknown };
    expect(await output.validate({ spec: byUniversity })).toEqual({ success: true, value: byUniversity });
    expect(await output.validate(byUniversity)).toMatchObject({ success: false });
  });

  it("answers with the pattern the model wrote: prizes by university, under a chip on the prizes", async () => {
    const asked = input("Which universities won the most prizes?", { under: [["LaureateAward"]] });
    const proposal = await runTask(ask, asked, { model: asking(byUniversity), id: "a1" });
    expect(proposal.verdict).toEqual({ ok: true });
    const answer = askAnswer(proposal.value, asked, "a1")!;
    expect(answer.pattern).toEqual(PRIZES_BY_UNIVERSITY);
    expect(answer.tile).toMatchObject({ id: "a1", kind: "chart", x: "university.name" });
  });

  it("words a spec as a reader would ask it, in the graph's names", () => {
    const laureate = { as: "laureate", type: "Laureate" };
    expect(questionOf({ match: [laureate], where: [{ field: "laureate.gender", in: ["female"] }], show: { kind: "stat", measure: { op: "count" } } })).toBe(
      "How many laureates are there, where gender is female?",
    );
    expect(questionOf({ match: [laureate], show: { kind: "stat", measure: { op: "avg", field: "laureate.birthYear" } } })).toBe("Mean birth year of laureates");
    expect(questionOf(byUniversity)).toBe("Laureate awards by university name");
  });

  it("offers questions read off the schema, no model asked, each one the oracles hold", async () => {
    const offers = await askOffers({ graph: NOBEL, engine: NOBEL_ENGINE });
    // One type each: a chart where the type has a category, then the count of each type not asked
    // about; a country's name is no category, and the awards by their laureate's gender wait behind
    // the laureates by theirs.
    expect(offers.map((o) => questionOf(o.value))).toEqual([
      "Laureates by gender",
      "How many countries are there?",
      "How many categories are there?",
      "How many universities are there?",
    ]);
    expect(offers.every((o) => o.verdict.ok && o.attempts === 0)).toBe(true);
  });

  it("offers a graph of one type with no category more than its count: an average and a largest", async () => {
    const awards = { ...NOBEL, vertexTypes: NOBEL.vertexTypes.filter((t) => t.type === "LaureateAward"), edgeTypes: [] };
    const offers = await askOffers({ graph: awards, engine: NOBEL_ENGINE });
    // The sample's award year is an int32 `fieldStats` reads as a measure, so its mean is offered: the
    // measure is analytics' to call, not the offers'.
    expect(offers.map((o) => questionOf(o.value))).toEqual(["How many laureate awards are there?", "Mean date of laureate awards", "Max share of laureate awards"]);
    expect(offers.every((o) => o.verdict.ok)).toBe(true);
  });

  it("offers only questions about a filtered type under the page's filter", async () => {
    const selection = crossfilterOver(NOBEL);
    const laureates = relationOver(NOBEL, [{ as: "laureate", type: "Laureate" }]);
    selection.update(onRelation(clausePoints(["laureate.gender"], [["female"]], { source: {} }), laureates));
    const offers = await askOffers({ graph: NOBEL, engine: NOBEL_ENGINE, selection });
    expect(offers.length).toBeGreaterThan(0);
    expect(offers.every((o) => o.value.match.some((m) => "type" in m && m.type === "Laureate"))).toBe(true);
  });

  it("sends a field the pattern does not have back, at its pointer, and takes the repair", async () => {
    const lost: AskSpec = { ...byUniversity, show: { ...byUniversity.show, x: "University.name" } as AskSpec["show"] };
    const proposal = await runTask({ ...ask, attempts: 2 }, input("Prizes by university?"), { model: asking(lost, byUniversity) });
    expect(proposal.attempts).toBe(2);
    expect(proposal.verdict).toEqual({ ok: true });
  });

  it("says what the graph refuses: an unnamed vertex, an edge it lacks, a property, a count, a chip out of reach", async () => {
    const refusal = async (spec: AskSpec, extra: Partial<AskInput> = {}) => {
      const proposal = await runTask({ ...ask, attempts: 1 }, input("", extra), { model: asking(spec) });
      return proposal.verdict.ok ? [] : "findings" in proposal.verdict ? proposal.verdict.findings.map((f) => [f.rule.id, f.place]) : [];
    };
    const chart = (x: string, more: Partial<AskSpec> = {}): AskSpec => ({ ...byUniversity, show: { ...byUniversity.show, x } as AskSpec["show"], ...more });
    expect(await refusal(chart("university.name", { match: [{ type: "LaureateAward" }] }))).toEqual([["ask/unnamed", "/match/0"]]);
    expect(await refusal(chart("university.name", { match: [award, { edge: "category", direction: "out" }, university] }))).toEqual([["ask/no-match", "/match"]]);
    expect(await refusal(chart("university.label"))).toEqual([["ask/unmatched", "/show/x"]]);
    expect(await refusal(chart("country.name"))).toEqual([["ask/unmatched", "/show/x"]]);
    expect(await refusal({ ...byUniversity, where: [{ field: "university.age", in: [3] }] })).toEqual([["ask/unmatched", "/where/0/field"]]);
    expect(await refusal({ ...byUniversity, show: { ...byUniversity.show, y: { op: "count", variable: "laureate" } } as AskSpec["show"] })).toEqual([["ask/unmatched", "/show/y/variable"]]);
  });
});

describe("askAlternatives", () => {
  // Women laureates by the country they were born in.
  const women: AskSpec = {
    match: [{ as: "laureate", type: "Laureate" }, { edge: "birthPlace", direction: "out" }, { as: "country", type: "Country" }],
    show: { kind: "chart", type: "bar", x: "country.name", y: { op: "count" } },
    where: [{ field: "laureate.gender", in: ["female"] }],
  };

  it("offers each slot's other values, as whole specs, a condition's as the graph answers them", async () => {
    const values = await askValues(women, { graph: NOBEL, engine: NOBEL_ENGINE });
    const chips = askAlternatives(women, input(""), values);
    expect(chips.map((c) => [c.slot, c.label, c.value])).toEqual([
      ["count", "Counting", "laureate"],
      ["x", "By", "country.name"],
      ["where.0", "laureate.gender", "female"],
    ]);
    expect(chips[0]!.options.map((o) => o.label)).toEqual(["country"]);
    const where = chips[2]!.options;
    expect(where.map((o) => o.label)).toEqual(["male", "any"]);
    expect(where[0]!.spec.where).toEqual([{ field: "laureate.gender", in: ["male"] }]);
    expect(where[1]!.spec.where).toEqual([]);
  });

  it("offers a condition only any until its values are read", () => {
    const chip = askAlternatives(women, input("")).find((c) => c.slot === "where.0")!;
    expect(chip.options.map((o) => o.label)).toEqual(["any"]);
  });
});
