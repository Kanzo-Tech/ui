import { describe, expect, it } from "vitest";
import { cites, explain, whole, type ExplainInput } from "./explain.js";

const input: ExplainInput = {
  question: "Which provinces have the most empty homes in 2021?",
  read: "share of Province by name?",
  rows: [
    { name: "Ourense", share: 0.3104, homes: 231000 },
    { name: "Lugo", share: 0.26, homes: 98500 },
  ],
};
const said = (answer: string) => cites({ answer }, input).map((f) => f.message);

describe("cites, the explain Task's oracle", () => {
  it("holds a figure the rows hold, as written: rounded to its decimals, separated, or a share as a percentage", () => {
    expect(said("**Ourense** leads with **31%**, then **Lugo** with 26%.")).toEqual([]);
    expect(said("Ourense has 231,000 empty homes; its share is 0.31.")).toEqual([]);
    // A figure of the question is not the model's to have made up.
    expect(said("In 2021, Ourense led.")).toEqual([]);
  });

  it("reads a figure with either separator, and a hyphen between numbers as no minus", () => {
    expect(said("**Ourense** tiene **231.000** viviendas vacías, un **31,04 %**.")).toEqual([]);
    expect(said("Lugo: 98 500 no; 98.500 sí.")).toEqual(["98 is not a figure the rows hold. Write only the figures they hold, as they hold them.", "500 is not a figure the rows hold. Write only the figures they hold, as they hold them."]);
    expect(cites({ answer: "Opened on 2024-03-05." }, { ...input, rows: [{ opened: "2024-03-05" }] })).toEqual([]);
  });

  it("refuses a figure the rows do not hold — a sum done in its head among them — and an empty answer", () => {
    expect(said("Together they have 329,500 empty homes.")).toEqual(["329,500 is not a figure the rows hold. Write only the figures they hold, as they hold them."]);
    expect(said("Ourense leads with 40%.")).toHaveLength(1);
    expect(said("  ")).toEqual(["Write the answer: one to three sentences."]);
  });

  it("holds an answer of a few rows to every one of them, the row with no value too", () => {
    const byGender: ExplainInput = { question: "Laureates by gender", read: "Laureates by gender", rows: [{ gender: "male", Count: 923 }, { gender: "female", Count: 67 }, { gender: null, Count: 28 }] };
    expect(whole({ answer: "**923** male and **67** female." }, byGender).map((f) => f.message)).toEqual(["The row gender: (none); Count: 28 is not in the answer. Name every row: there are only 3."]);
    expect(whole({ answer: "**923** male, **67** female and **28** with none." }, byGender)).toEqual([]);
    expect(explain.prompt(byGender, "")).toContain("- gender: (none); Count: 28");
  });

  it("shows the model the question, what the query read, and its rows", () => {
    expect(explain.prompt(input, "")).toBe(
      ["Question: Which provinces have the most empty homes in 2021?", "The query read: share of Province by name?", "Its rows:", '- name: "Ourense"; share: 0.3104; homes: 231000', '- name: "Lugo"; share: 0.26; homes: 98500'].join("\n"),
    );
  });
});
