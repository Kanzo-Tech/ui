import { jsonSchema, isStepCount, tool, ToolLoopAgent, type LanguageModel, type Tool, type ToolSet } from "ai";
import { answerRelation, askAnswer, checkSpec, fieldsOf, found, valuesOf, type AskInput, type AskSpec } from "./ask.js";
import { readSql } from "./ask-sql.js";
import { readingSchema, specOf, type AskReading } from "./ask-reading.js";
import { readAnswer, type AnswerOutput, type QueryRow } from "./read.js";
import { clauseSemiJoin, onRelation, relationOver, type Selection } from "@kanzo-tech/mosaic";
import type { Engine as PageEngine } from "@kanzo-tech/mosaic/engine";

/**
 * The graph and the page's engine the agent runs on, which reads its statements and its answers'
 * tiles, and the page's selection, which `select` publishes to: without it the agent has no `select`.
 */
export type AskOver = Pick<AskInput, "graph"> & { readonly engine: PageEngine; readonly selection?: Selection };

/**
 * **Ask as one agent**: the model reads the question, looks values up and runs SQL over the graph's
 * tables, as many steps as it needs, and answers in words. Every number is the engine's: the model
 * never sees the data but for the rows its own statements read, and each statement is a step the
 * person can open — its title, its SQL and every row it read — which is how the answer is traced, as
 * Databricks Genie's *Show code*, Hex's cited cells and Snowflake Intelligence's query trace are. No
 * check compares the answer's words with the rows: one did (`unbacked`, a number matched against the
 * cells), and it flagged street names a query read («8 Ave & E 14 St») while passing any 29 that any
 * cell held — a false alarm and a false assurance at once. What would bring one back: a provider
 * that cites the tool result each figure came from, as Anthropic's search-result citations do for text.
 * **One agent, whatever the model**: a model in the page (Qwen through WebLLM) and one a host reaches
 * are the same `ToolLoopAgent` with the same tools; only the model, how far a host lets it go
 * (`steps`) and how many rows it reads (`rows`), change. There is no path of the page's own: a small
 * model's misses are the agent's to measure, not a second pipeline's to cover.
 *
 * Its tools are one way each: `find` looks a value up (`found`), `query` runs a statement through
 * `readSql` (one `SELECT`, the page's tables, no table function), and `show` takes a short reading
 * (`specOf`) that the graph makes a spec, checks (`checkSpec`) and reads as the `AnswerCard` — so a
 * chart the agent shows goes on a dashboard as any other tile does.
 *
 * **What would reverse it:** a held-out set of analysis questions where the model in the page, given
 * these tools, answers wrong without a word so often that the page is better off with no answer —
 * then the page offers the reached model only, still with this agent.
 */

/** What the agent is given: the graph and its engine, the model, and how many steps it may take. */
export interface AskAgentOptions extends AskOver {
  readonly model: LanguageModel;
  /** At most this many model calls, the last one the answer. A model in the page is given fewer. */
  readonly steps?: number;
  /**
   * How many of a statement's rows the model reads, by default {@link ROWS}. The person reads them all
   * (up to the engine's cap): the tool's output is every row, and only what goes to the model
   * (`toModelOutput`, the AI SDK's split between a tool's result and the model's copy) is cut — and
   * says it was cut, and of how many, so no conclusion is drawn from a partial list as if it were whole.
   * A host whose model leaves the page sets it, since it is what of the data leaves with each step.
   */
  readonly rows?: number;
}

/** As many rows of a statement as the model reads back when the host says nothing: enough to see a ranking, few enough for a small context. */
export const ROWS = 20;

/** The model calls a host lets the agent make when it names none: a lookup, a few statements and the answer. */
const STEPS = 8;

const INSTRUCTIONS = `You answer questions about a graph's data by running DuckDB SQL over its tables, then answering in a few plain sentences.
Each vertex type is a table of its name, its key the column id and its properties the others; each edge type is a table of two columns, src and dst, the ids of its source and its destination.
Use the tools: find looks up how a value the question names is written in the data; query runs one SELECT and returns its first rows and how many there are; show draws the answer as a chart for the person; select, when you have it, selects in the person's graph the things your answer names. Run as many queries as the question needs: to compare, to break down, to check a first result. When the answer compares, breaks down, ranks or lists, show it: never write a table in your reply, since what show draws can go on a dashboard and a table in words cannot.\nShow every chart before you write your reply. Then write the reply in one go: only the answer, not the steps you took, since the person sees each query. Place each chart you showed where it belongs, on a line of its own, by the ref show gave it: the sentence that leads to it, the line [[chart-1]], then what the chart says.
Every number in your answer must come from a query's rows. Compute shares, averages, differences and correlations in SQL, not in your head. If the data cannot answer the question, say so and say what is missing. If the question can be read two ways that give different answers, give both, each with its numbers.`;

/** The tables the model writes against, with their columns, the kinds of their values and the commonest few. */
function schemaOf(input: Pick<AskInput, "graph">, values: Readonly<Record<string, readonly string[]>>): string {
  const { graph } = input;
  return [
    "Vertex tables:",
    ...graph.vertexTypes.map(
      (t) =>
        `- ${t.type} (${["id", ...fieldsOf(graph, t.type).map((f) => `${f.name} ${f.kind}${values[`${t.type}.${f.name}`]?.length ? `: ${values[`${t.type}.${f.name}`]!.join(", ")}` : ""}`)].join("; ")})`,
    ),
    "Edge tables, each with the join that crosses it:",
    ...graph.edgeTypes.map((e) => `- ${e.name} (src = ${e.srcType}.id, dst = ${e.dstType}.id): ${joinOf(e)}`),
  ].join("\n");
}

/**
 * An edge's join, written out: `FROM A JOIN A_e_B ON A_e_B.src = A.id JOIN B ON B.id = A_e_B.dst`.
 * Measured with Qwen3-4B on ten analysis questions, told only each edge's `src` and `dst`: on five it
 * joined an edge by a column its tables do not have (`LaureateAward.dst`, `Laureate.id` to an award's
 * edge), mended it wrong and ran out of steps.
 */
const joinOf = (e: Pick<AskInput["graph"]["edgeTypes"][number], "name" | "srcType" | "dstType">) =>
  e.srcType === e.dstType
    ? `FROM ${e.srcType} a JOIN ${e.name} e ON e.src = a.id JOIN ${e.dstType} b ON b.id = e.dst`
    : `FROM ${e.srcType} JOIN ${e.name} ON ${e.name}.src = ${e.srcType}.id JOIN ${e.dstType} ON ${e.dstType}.id = ${e.name}.dst`;

/**
 * What a `query` step hands back: every row it read and how many there were, or what refused it.
 * `count` is one more than the engine's cap when the cap cut the rows (`readSql`'s `ROWS + 1`).
 */
export type AskQueryOutput = { readonly rows: readonly QueryRow[]; readonly count: number } | { readonly refused: string };

/** What `find` hands back: where values named in some words are written, or why none are. */
export type AskFindOutput = readonly { readonly table: string; readonly property: string; readonly value: string }[] | string;

/** An answer as `show` read it: the card's rows, with the spec they were read for. */
type AskOutput = AnswerOutput & { readonly spec: AskSpec };

/** What `show` hands back: the answer as its card draws it, or why the reading is not one. */
export type AskShowOutput = (AskOutput & { readonly ref: string }) | { readonly refused: string };

/** What a `query` asks: what it looks for, in the person's words, and the statement. */
export interface AskQueryInput {
  readonly title: string;
  readonly sql: string;
}

/** What a `select` asks: what it selects, in the person's words, the vertex type, and the statement returning their `id`. */
export interface AskSelectInput {
  readonly title: string;
  readonly type: string;
  readonly sql: string;
}

/** What `select` hands back: how many it selected in the graph, or what refused it. */
export type AskSelectOutput = { readonly selected: number } | { readonly refused: string };

/** The agent's tools, named so a host's types reach them without the SDK's internal packages. `select` refuses, and the agent never offers it, when the page hands no selection. */
export interface AskTools extends ToolSet {
  find: Tool<{ words: string }, AskFindOutput>;
  query: Tool<AskQueryInput, AskQueryOutput>;
  show: Tool<AskReading, AskShowOutput>;
  select: Tool<AskSelectInput, AskSelectOutput>;
}

/** The most a `select` publishes: `readSql`'s cap, past which the selection would be a cut list. */
const SELECTED = 1000;

/**
 * **`select`: the things the answer names, selected in the graph** — Cosmograph's assistant selects
 * matching points the same way. The model writes a statement returning the `id` of one vertex type,
 * and the rows are published on the page's selection as one semi-join on that type (`clauseSemiJoin`),
 * as *Filter the page to these rows* publishes an answer's: the graph view greys what it does not
 * hold, the dashboard narrows, and its chip, titled as the model titled it, takes it back. One source
 * for the agent, so a second `select` replaces the first. What would reverse it: a page where a
 * selection from the agent unasked-for is worse than none — then the card's funnel is the only way in.
 */
function selectTool(input: AskOver) {
  const source = { reset() {} };
  const { graph, selection } = input;
  const types = graph.vertexTypes.map((t) => t.type);
  return tool({
    description:
      "Select things in the person's graph view: one SELECT over the tables returning the id column of one vertex table, the things your answer names (the top three universities, the laureates who…). title says what is selected, in a few plain words. A new select replaces the last.",
    inputSchema: jsonSchema<AskSelectInput>({
      type: "object",
      properties: { title: { type: "string" }, type: { type: "string", enum: types }, sql: { type: "string" } },
      required: ["title", "type", "sql"],
      additionalProperties: false,
    }),
    execute: async ({ title, type, sql }): Promise<AskSelectOutput> => {
      if (!selection) return { refused: "This page has no graph to select in." };
      const read = await readSql(sql, input);
      if ("refused" in read) return read;
      if (read.rows.length > 0 && !("id" in read.rows[0]!)) return { refused: `Return the id column of ${type}.` };
      if (read.rows.length > SELECTED) return { refused: `It returns more than ${SELECTED} rows: select fewer.` };
      const keys = read.rows.map((row) => row.id as string | number);
      const variable = `${type.charAt(0).toLowerCase()}${type.slice(1)}`.replace(/[^A-Za-z0-9]/g, "") || "v";
      selection.update(onRelation(clauseSemiJoin(variable, keys, { source, label: title }), relationOver(graph, [{ as: variable, type }])));
      return { selected: keys.length };
    },
  });
}

/**
 * Rows as the model reads them: the first `rows`, and when there were more, a line saying so. The
 * model is told the whole count either way, so a ranking of 20 out of 400 is read as the top of it.
 */
function readBack(output: AskQueryOutput | AskShowOutput, rows: number) {
  if ("refused" in output) return { type: "json" as const, value: { refused: output.refused } };
  // A chart's place in the reply: the model writes the line, the person's chat draws the chart there.
  const ref = "ref" in output ? { ref: output.ref, place: `Place this chart in your reply on a line of its own: [[${output.ref}]]` } : {};
  const all = output.rows ?? [];
  const count = "count" in output ? (output as { count: number }).count : all.length;
  const cut = all.length > rows;
  return {
    type: "json" as const,
    value: {
      ...ref,
      rows: all.slice(0, rows) as never,
      count,
      ...(cut ? { note: `Only the first ${rows} of ${count} rows are shown here. Do not conclude anything about the rows not shown: aggregate in SQL instead.` } : {}),
    },
  };
}

/** The agent's tools over `input`: `find`, `query` and `show`; the model reads `rows` of each statement. */
export function askTools(input: AskOver, options: { rows?: number } = {}): AskTools {
  const rows = options.rows ?? ROWS;
  // What refused each statement already run: Qwen3.5-9B sent one failing statement seven times over.
  const refused = new Map<string, string>();
  let shown = 0;
  return {
    find: tool({
      description: "Find how values named in some words are written in the data: which table and property hold them.",
      inputSchema: jsonSchema<{ words: string }>({ type: "object", properties: { words: { type: "string" } }, required: ["words"], additionalProperties: false }),
      execute: async ({ words }, { abortSignal }): Promise<AskFindOutput> => {
        const values = (await found(words, input, abortSignal)).map((f) => ({ table: f.type, property: f.property, value: f.value }));
        // An empty list said nothing: Qwen3.5-9B asked again for the same words six times running.
        return values.length ? values : `No value in the data is written as any of «${words}». find looks up values, not tables or properties: those are listed in the instructions.`;
      },
    }),
    query: tool({
      description: `Run one DuckDB SELECT over the tables. Returns its first ${rows} rows and how many rows it read. title says what the query looks for, in a few plain words the person reads in place of the SQL: "Electric share of rides by station age".`,
      // `title` first: the model says what it is after before it writes how, and the person's step
      // reads it while the statement streams — Claude Code's `description` on a shell command.
      inputSchema: jsonSchema<AskQueryInput>({
        type: "object",
        properties: { title: { type: "string" }, sql: { type: "string" } },
        required: ["title", "sql"],
        additionalProperties: false,
      }),
      execute: async ({ sql }): Promise<AskQueryOutput> => {
        const again = refused.get(sql.trim());
        if (again !== undefined) return { refused: `This exact statement already failed: ${again} Write a different one.` };
        const read = await readSql(sql, input);
        if ("refused" in read) refused.set(sql.trim(), read.refused);
        return "refused" in read ? read : { rows: read.rows, count: read.rows.length };
      },
      toModelOutput: ({ output }) => readBack(output, rows),
    }),
    show: tool({
      description:
        "Show the person the answer as a chart, a figure or a table, once a query has found it: what is measured, what it is broken down by or lists, and its filters, in the names of the tables. Use it when the answer compares, breaks down or ranks; the person can add it to a dashboard.",
      inputSchema: jsonSchema<AskReading>(readingSchema(input.graph)),
      execute: async (reading, { abortSignal }): Promise<AskShowOutput> => {
        const read = specOf(reading, input.graph);
        if ("wrong" in read) return { refused: read.wrong };
        if ("ways" in read) return { refused: "The types it names are linked more than one way; a query can show it instead." };
        const { spec } = read;
        const wrong = await checkSpec(spec, input);
        if (wrong.length > 0) return { refused: wrong.map((f) => f.message).join(" ") };
        const answer = askAnswer(spec, input, `agent-${++shown}`);
        if (!answer) return { refused: "Its pattern is not the graph's." };
        const output = await readAnswer(answer, answerRelation(spec.match, input.graph), { ...input, signal: abortSignal });
        return { ...output, spec, ref: `chart-${shown}` };
      },
      toModelOutput: ({ output }) => readBack(output, rows),
    }),
    select: selectTool(input),
  } satisfies ToolSet;
}

/** The agent: the schema in its instructions, `askTools`, and at most `steps` model calls. */
export async function askAgent(options: AskAgentOptions, signal?: AbortSignal): Promise<ToolLoopAgent<never, AskTools>> {
  const values = await valuesOf(options.graph, options.engine, signal);
  const steps = options.steps ?? STEPS;
  return new ToolLoopAgent({
    model: options.model,
    instructions: `${INSTRUCTIONS}\n\n${schemaOf(options, values)}`,
    tools: askTools(options, { rows: options.rows }),
    stopWhen: isStepCount(steps),
    // The last call answers: a loop that ends on a tool call ends with nothing to show.
    // A page with no selection is never offered `select`.
    prepareStep: ({ stepNumber }) =>
      stepNumber === steps - 1 ? { toolChoice: "none" as const, activeTools: [] } : options.selection ? {} : { activeTools: ["find" as const, "query" as const, "show" as const] },
  });
}
