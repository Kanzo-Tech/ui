import { jsonSchema, isStepCount, tool, ToolLoopAgent, type LanguageModel, type StepResult, type Tool, type ToolSet } from "ai";
import { fieldsOf, found, valuesOf, type AskInput } from "./ask.js";
import { readSql } from "./ask-sql.js";
import type { QueryRow } from "./read.js";

/**
 * **Ask as one agent**: the model reads the question, looks values up and runs SQL over the graph's
 * tables, as many steps as it needs, and answers in words. Every number is the engine's: the model
 * never sees the data but for the rows its own statements read, and `unbacked` names each figure of
 * the answer that no step read. The same agent runs on a model in the page and on one a host
 * reaches; only the model, and how far a host lets it go (`steps`), change.
 *
 * Its tools are Ask's own pieces, so there is one way to look up a value and one way to run a
 * statement: `found` is the lookup the reading does, `readSql` the oracle the second reading's
 * statement passes (one `SELECT`, the page's tables, no table function).
 *
 * **What would reverse it:** a held-out set of analysis questions where a model in the page, given
 * these tools, answers wrong without a word more often than the one-shot reading does on the same
 * questions — then the page keeps the reading and only a reached model runs this.
 */

/** What the agent is given: the graph and its engine, the model, and how many steps it may take. */
export interface AskAgentOptions extends Pick<AskInput, "graph" | "engine"> {
  readonly model: LanguageModel;
  /** At most this many model calls, the last one the answer. A model in the page is given fewer. */
  readonly steps?: number;
  /**
   * Who decides the steps. `"agent"` (the default): the model, up to `steps`. `"search"`: the loop —
   * one `find`, then `query` until a statement reads rows (at most `SEARCH_QUERIES`), then the answer.
   * The same tools and the same loop; only who picks the next tool changes.
   */
  readonly mode?: "agent" | "search";
}

/** As many rows of a statement as the model reads back: enough to see a ranking, few enough for a small context. */
const SHOWN = 20;

/** The model calls a host lets the agent make when it names none: a lookup, a few statements and the answer. */
const STEPS = 8;

/** The statements a search may write: one, and one more when the first is refused or reads nothing. */
const SEARCH_QUERIES = 2;

/** Whether a step's `query` read rows: what ends a search. */
const read = (step: Pick<StepResult<ToolSet>, "toolResults">) =>
  step.toolResults.some((r) => {
    const output = r.output as AskQueryOutput | undefined;
    return typeof output === "object" && output !== null && "rows" in output && output.rows.length > 0;
  });

/**
 * A search's steps, fixed by the loop: `find` first, `query` until one reads rows, then the answer
 * with no tool. A small model given the choice measured looping on an empty `find` and ending on a
 * tool call; here it only ever writes the next argument, which is what the one-shot reading asked of it.
 */
function searchStep({ stepNumber, steps }: { stepNumber: number; steps: readonly Pick<StepResult<ToolSet>, "toolResults">[] }) {
  if (stepNumber === 0) return { activeTools: ["find" as const], toolChoice: { type: "tool" as const, toolName: "find" as const } };
  if (stepNumber > SEARCH_QUERIES || read(steps.at(-1)!)) return { activeTools: [], toolChoice: "none" as const };
  return { activeTools: ["query" as const], toolChoice: { type: "tool" as const, toolName: "query" as const } };
}

const INSTRUCTIONS = `You answer questions about a graph's data by running DuckDB SQL over its tables, then answering in a few plain sentences.
Each vertex type is a table of its name, its key the column id and its properties the others; each edge type is a table of two columns, src and dst, the ids of its source and its destination.
Use the tools: find looks up how a value the question names is written in the data; query runs one SELECT and returns its first rows and how many there are. Run as many queries as the question needs: to compare, to break down, to check a first result.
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

/** What a `query` step hands back: the rows the model reads, how many there were, or what refused the statement. */
export type AskQueryOutput = { readonly rows: readonly QueryRow[]; readonly count: number } | { readonly refused: string };

/** What `find` hands back: where values named in some words are written, or why none are. */
export type AskFindOutput = readonly { readonly table: string; readonly property: string; readonly value: string }[] | string;

/** The agent's two tools, named so a host's types reach them without the SDK's internal packages. */
export interface AskTools extends ToolSet {
  find: Tool<{ words: string }, AskFindOutput>;
  query: Tool<{ sql: string }, AskQueryOutput>;
}

/** The agent's tools over `input`: `find` and `query`. */
export function askTools(input: Pick<AskInput, "graph" | "engine">): AskTools {
  // What refused each statement already run: Qwen3.5-9B sent one failing statement seven times over.
  const refused = new Map<string, string>();
  return {
    find: tool({
      description: "Find how values named in some words are written in the data: which table and property hold them.",
      inputSchema: jsonSchema<{ words: string }>({ type: "object", properties: { words: { type: "string" } }, required: ["words"], additionalProperties: false }),
      execute: async ({ words }, { abortSignal }): Promise<AskFindOutput> => {
        const values = (await found({ ...input, question: words }, abortSignal)).map((f) => ({ table: f.type, property: f.property, value: f.value }));
        // An empty list said nothing: Qwen3.5-9B asked again for the same words six times running.
        return values.length ? values : `No value in the data is written as any of «${words}». find looks up values, not tables or properties: those are listed in the instructions.`;
      },
    }),
    query: tool({
      description: `Run one DuckDB SELECT over the tables. Returns its first ${SHOWN} rows and how many rows it read.`,
      inputSchema: jsonSchema<{ sql: string }>({ type: "object", properties: { sql: { type: "string" } }, required: ["sql"], additionalProperties: false }),
      execute: async ({ sql }): Promise<AskQueryOutput> => {
        const again = refused.get(sql.trim());
        if (again !== undefined) return { refused: `This exact statement already failed: ${again} Write a different one.` };
        const read = await readSql(sql, { ...input, question: "" });
        if ("refused" in read) refused.set(sql.trim(), read.refused);
        return "refused" in read ? read : { rows: read.rows.slice(0, SHOWN), count: read.rows.length };
      },
    }),
  } satisfies ToolSet;
}

/** The agent: the schema in its instructions, `askTools`, and at most `steps` model calls. */
export async function askAgent(options: AskAgentOptions, signal?: AbortSignal): Promise<ToolLoopAgent<never, AskTools>> {
  const values = await valuesOf(options.graph, options.engine, signal);
  const search = options.mode === "search";
  const steps = search ? SEARCH_QUERIES + 2 : (options.steps ?? STEPS);
  return new ToolLoopAgent({
    model: options.model,
    instructions: `${INSTRUCTIONS}\n\n${schemaOf(options, values)}`,
    tools: askTools(options),
    stopWhen: isStepCount(steps),
    // The last call answers: a loop that ends on a tool call ends with nothing to show.
    prepareStep: (step) =>
      search ? searchStep(step) : step.stepNumber === steps - 1 ? { toolChoice: "none" as const, activeTools: [] } : {},
  });
}

/** A number as it is written, without the thousands' commas: `1,204.5` is 1204.5. */
const NUMBER = /(?<![\w.])-?\d[\d,]*(?:\.\d+)?%?/g;

/**
 * **The figures of an answer that no step read** — each number the text writes that is neither in
 * the question nor, at the precision the text writes it, a cell of a row a `query` step read.
 * `outputs` are the agent's tool outputs, as a run's steps or a chat message's tool parts hold
 * them; any that is not a `query`'s rows is passed over. A share written as a percentage is backed
 * by its fraction (`38%` by `0.38`). What it cannot prove: that a backed number is said of the right
 * thing — `29` is backed by any cell that holds 29.
 */
export function unbacked(text: string, question: string, outputs: readonly unknown[]): string[] {
  const cells = outputs.flatMap((output) => {
    if (typeof output !== "object" || output === null || !("rows" in output)) return [];
    const read = output as Extract<AskQueryOutput, { rows: unknown }>;
    return [read.count, ...read.rows.flatMap((row) => Object.values(row))];
  });
  const numbers = cells.map(Number).filter((n) => Number.isFinite(n));
  const said = new Set((question.match(NUMBER) ?? []).map((n) => n.replace(/,/g, "")));
  return (text.match(NUMBER) ?? []).filter((written) => {
    const plain = written.replace(/,/g, "");
    if (said.has(plain)) return false;
    const percent = plain.endsWith("%");
    const value = Number(plain.replace(/%$/, ""));
    const decimals = plain.replace(/%$/, "").split(".")[1]?.length ?? 0;
    const at = (n: number) => Number(n.toFixed(decimals)) === value;
    return !numbers.some((n) => at(n) || (percent && (at(n * 100) || Math.abs(n * 100 - value) < 0.5)));
  });
}
