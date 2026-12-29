import { scriptedModel } from "../testing.js";
import { beforeAll, describe, expect, it } from "vitest";
import { askAgent } from "./ask-agent.js";
import { testDatabase, type TestDatabase } from "../testing/duckdb.js";
import { NOBEL } from "../testing/nobel.js";
import { crossfilterOver } from "@kanzo-tech/mosaic";

// The page's engine over the connection the Nobel graph is attached on: what a host hands the agent.
let db: TestDatabase;
beforeAll(async () => {
  db = await testDatabase();
});

/** The agent over the Nobel graph, streamed to its end — the scripted model calls a tool only in a stream. */
async function answered(prompt: string, model: Parameters<typeof askAgent>[0]["model"], options: Partial<Parameters<typeof askAgent>[0]> = {}) {
  const stream = await (await askAgent({ model, graph: NOBEL, engine: db.engine, ...options })).stream({ prompt });
  return { steps: await stream.steps, text: await stream.text };
}

describe("askAgent", () => {
  it("runs the model's statement on the engine and hands the rows back before it answers", async () => {
    const model = scriptedModel({
      turns: [
        { once: true, reply: { tool: "query", input: { title: "Women laureates", sql: "SELECT count(*) AS n FROM Laureate WHERE gender = 'female'" } } },
        { reply: { text: "4 women won a prize." } },
      ],
    });
    const result = await answered("How many women won?", model);
    expect(result.steps[0]!.toolResults[0]!.output).toEqual({ rows: [{ n: 4 }], count: 1 });
  });

  it("hands back what refused a statement that reads outside the page's tables", async () => {
    const model = scriptedModel({
      turns: [
        { once: true, reply: { tool: "query", input: { title: "A file", sql: "SELECT * FROM read_csv('https://example.com/x.csv')" } } },
        { reply: { text: "The data cannot answer it." } },
      ],
    });
    const result = await answered("Read that file", model);
    expect(result.steps[0]!.toolResults[0]!.output).toMatchObject({ refused: expect.stringContaining("read_csv") });
  });

  it("hands the person every row and the model the first `rows`, told how many there were", async () => {
    const model = scriptedModel({
      turns: [
        { once: true, reply: { tool: "query", input: { title: "Laureates", sql: "SELECT id FROM Laureate ORDER BY id" } } },
        { reply: { text: "There are many." } },
      ],
    });
    const result = await answered("List the laureates", model, { rows: 3 });
    const output = result.steps[0]!.toolResults[0]!.output as { rows: unknown[]; count: number };
    expect(output.rows.length).toBe(output.count);
    expect(output.count).toBeGreaterThan(3);
    const told = JSON.stringify(model.doStreamCalls[1]!.prompt.filter((m) => m.role === "tool"));
    expect(told).toContain(`Only the first 3 of ${output.count} rows are shown here`);
    expect(told.match(/"id":/g)?.length).toBe(3);
  });

  it("shows a breakdown as the answer its card draws, read on the page's engine", async () => {
    const reading = { reading: "prizes by category", answer: "breakdown", measure: { agg: "count", of: "LaureateAward" }, group: "Category.name", show: null, filters: [], top: null };
    const model = scriptedModel({
      turns: [
        { once: true, reply: { tool: "show", input: reading } },
        { reply: { text: "Physics leads." } },
      ],
    });
    const result = await answered("Prizes by category?", model);
    const output = result.steps[0]!.toolResults[0]!.output as { rows: { [k: string]: unknown }[]; spec: { show: { kind: string } } };
    expect(output.spec.show.kind).not.toBe("stat");
    expect(output.rows.length).toBeGreaterThan(1);
  });

  it("selects in the graph the things the answer names, as one clause a second select replaces", async () => {
    const selection = crossfilterOver(NOBEL);
    const women = { title: "Women laureates", type: "Laureate", sql: "SELECT id FROM Laureate WHERE gender = 'female'" };
    const model = scriptedModel({
      turns: [
        { once: true, reply: { tool: "select", input: women } },
        { once: true, reply: { tool: "select", input: { ...women, title: "The first two", sql: "SELECT id FROM Laureate ORDER BY id LIMIT 2" } } },
        { reply: { text: "Selected." } },
      ],
    });
    const result = await answered("Show me the women", model, { selection });
    expect(result.steps[0]!.toolResults[0]!.output).toEqual({ selected: 4 });
    expect(result.steps[1]!.toolResults[0]!.output).toEqual({ selected: 2 });
    expect(selection.clauses.map((c) => (c.meta as { label?: string } | undefined)?.label)).toEqual(["The first two"]);
  });

  it("never offers select on a page that hands no selection", async () => {
    const model = scriptedModel({ turns: [{ reply: { text: "Nothing to select." } }] });
    await answered("Select the women", model);
    expect(model.doStreamCalls[0]!.tools?.map((t) => t.name)).toEqual(["find", "query", "show"]);
  });
});
