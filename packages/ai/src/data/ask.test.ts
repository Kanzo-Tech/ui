import { clausePoints, crossfilterOver, onRelation, relationOver } from "@kanzo-tech/mosaic";
import { describe, expect, it } from "vitest";
import { askOffers } from "./ask-offers.js";
import { askAnswer, checkSpec, found, questionOf, type AskInput, type AskSpec, typeWords } from "./ask.js";
import { NOBEL, NOBEL_ENGINE } from "../testing/nobel.js";

const input = (extra: Partial<AskInput> = {}): AskInput => ({ graph: NOBEL, engine: NOBEL_ENGINE, ...extra });
const over = input();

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

describe("found", () => {
  it("finds a value the commonest few leave out, with the words it was found by", async () => {
    const values = await found("How many laureates were born in Japan?", over);
    expect(values).toContainEqual({ type: "Country", property: "name", value: "Japan", words: "japan", how: "whole" });
  });

  it("finds a value by a run of words, split as the value is, and a misspelling", async () => {
    const atoms = (vs: Awaited<ReturnType<typeof found>>) => vs.map((f) => `${f.type}.${f.property}=${f.value}:${f.how}`);
    expect(atoms(await found("Who won Economic Sciences?", over))).toContain("Category.name=Economic Sciences:whole");
    expect(atoms(await found("Prizes in Chemestry", over))).toContain("Category.name=Chemistry:alike");
    expect(atoms(await found("Laureates of Associated Universities Inc", over))).toContain("University.name=Associated Universities Inc.:whole");
  });

  it("never finds a value the question names only in part", async () => {
    // *Universities* is a word of *Associated Universities Inc.*, and a word is not the value.
    expect((await found("Universities in Zurich", over)).map((f) => f.value)).not.toContain("Associated Universities Inc.");
    expect((await found("Laureates from Stanford", over)).filter((f) => f.type === "University")).toEqual([]);
  });
});

describe("Ask's spec", () => {
  it("is the answer it reads: prizes by university, under a chip on the prizes", async () => {
    const asked = input({ under: [["LaureateAward"]] });
    expect(await checkSpec(byUniversity, asked)).toEqual([]);
    const answer = askAnswer(byUniversity, asked, "a1")!;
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

  it("says what the graph refuses: an unnamed vertex, an edge it lacks, a property, a count, a chip out of reach", async () => {
    const refusal = async (spec: AskSpec, extra: Partial<AskInput> = {}) => (await checkSpec(spec, input(extra))).map((f) => [f.rule.id, f.place]);
    const chart = (x: string, more: Partial<AskSpec> = {}): AskSpec => ({ ...byUniversity, show: { ...byUniversity.show, x } as AskSpec["show"], ...more });
    expect(await refusal(chart("university.name", { match: [{ type: "LaureateAward" }] }))).toEqual([["ask/unnamed", "/match/0"]]);
    expect(await refusal(chart("university.name", { match: [award, { edge: "category", direction: "out" }, university] }))).toEqual([["ask/no-match", "/match"]]);
    expect(await refusal(chart("university.label"))).toEqual([["ask/unmatched", "/show/x"]]);
    expect(await refusal(chart("country.name"))).toEqual([["ask/unmatched", "/show/x"]]);
    expect(await refusal({ ...byUniversity, where: [{ field: "university.age", in: [3] }] })).toEqual([["ask/unmatched", "/where/0/field"]]);
    expect(await refusal({ ...byUniversity, show: { ...byUniversity.show, y: { op: "count", variable: "laureate" } } as AskSpec["show"] })).toEqual([["ask/unmatched", "/show/y/variable"]]);
  });
});
