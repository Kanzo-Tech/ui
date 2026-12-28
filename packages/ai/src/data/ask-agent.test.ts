import { scriptedModel } from "@kanzo-tech/llm/testing";
import { describe, expect, it } from "vitest";
import { askAgent, unbacked } from "./ask-agent.js";
import { NOBEL, NOBEL_ENGINE } from "../testing/nobel.js";

const read = (count: number, ...rows: Record<string, unknown>[]) => [{ rows, count }];

describe("unbacked", () => {
  it("names a figure no step read, and passes one a row holds at the precision written", () => {
    const steps = read(2, { category: "Peace", age: 67.43 }, { category: "Economic Sciences", age: 63.14 });
    expect(unbacked("Peace laureates are oldest, at 67.4 on average, against 63 in Economic Sciences.", "", steps)).toEqual([]);
    expect(unbacked("Peace laureates are oldest, at 71.", "", steps)).toEqual(["71"]);
  });

  it("passes a share written as a percentage of a fraction a row holds, a count of rows, and a number the question says", () => {
    const steps = read(13, { share: 0.384 });
    expect(unbacked("38% of the 13 awards since 2000 went abroad.", "Since 2000?", steps)).toEqual([]);
  });
});

/** The agent over the Nobel graph, streamed to its end — the scripted model calls a tool only in a stream. */
async function answered(prompt: string, model: Parameters<typeof askAgent>[0]["model"]) {
  const stream = await (await askAgent({ model, graph: NOBEL, engine: NOBEL_ENGINE })).stream({ prompt });
  return { steps: await stream.steps, text: await stream.text };
}

describe("askAgent", () => {
  it("runs the model's statement on the engine and hands the rows back before it answers", async () => {
    const model = scriptedModel({
      turns: [
        { once: true, reply: { tool: "query", input: { sql: "SELECT count(*) AS n FROM Laureate WHERE gender = 'female'" } } },
        { reply: { text: "4 women won a prize." } },
      ],
    });
    const result = await answered("How many women won?", model);
    expect(result.steps[0]!.toolResults[0]!.output).toEqual({ rows: [{ n: 4 }], count: 1 });
    const outputs = result.steps.flatMap((step) => step.toolResults.map((r) => r.output));
    expect(unbacked(result.text, "How many women won?", outputs)).toEqual([]);
  });

  it("hands back what refused a statement that reads outside the page's tables", async () => {
    const model = scriptedModel({
      turns: [
        { once: true, reply: { tool: "query", input: { sql: "SELECT * FROM read_csv('https://example.com/x.csv')" } } },
        { reply: { text: "The data cannot answer it." } },
      ],
    });
    const result = await answered("Read that file", model);
    expect(result.steps[0]!.toolResults[0]!.output).toMatchObject({ refused: expect.stringContaining("read_csv") });
  });
});
