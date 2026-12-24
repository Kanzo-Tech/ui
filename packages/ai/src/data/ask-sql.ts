import { rowsOf } from "@kanzo-tech/mosaic";
import type { Finding } from "@kanzo-tech/ui";
import { jsonSchema } from "ai";
import { defineTask, type Oracle } from "../task/index.js";
import { fieldsOf, foundLines, linked, previousLine, reachedOf, type AskContext, type AskInput } from "./ask.js";
import type { QueryRow } from "./read.js";

/**
 * **Ask's second reading: the same question as one SQL statement over the graph's tables.** An answer
 * is given only when this reading and the spec read the same rows (`sameRows`); when they differ, or
 * this one does not run, the person is asked which they meant, and both statements are in the steps.
 *
 * Measured with Qwen3-4B on CPU, on two sets of 30 held-out Nobel questions frozen before the runs (20
 * answerable, 5 ambiguous, 5 unanswerable; `packages/ai/bench` at 4978027, out of the tree since): the
 * spec alone answered 16 and 15 of 20 right but 8 and 9 of 30 wrong without a word; SQL alone 15 and 13
 * right, 1 and 4 wrong. Answering only when both read the same rows gave 11 of 20 right in each set, 0
 * and 2 wrong, and asked the person on 10 and 9 of the 10 that needed it — the two errors left were
 * the same mistake made twice ("recent" as the latest year). It costs a second call to the model.
 * The answer shown is the spec's, so its card, its chips and its crossfilter are what they were.
 *
 * **What would reverse it:** a held-out set where one reading alone is wrong without a word no more
 * often than the two together — then the second call buys nothing and goes.
 */

/** What the second reading writes: one DuckDB `SELECT`. */
export interface AskSql {
  /** `sql` when the tables answer the question; `ask` when it reads two ways that answer differently; `none` when the data cannot answer it. */
  readonly answer: "sql" | "ask" | "none";
  readonly sql: string;
}

/** As many rows as an answer's card reads, and one more, so a reading cut short is told from one that fits. */
const ROWS = 1000;

const SQL = `You write one DuckDB SELECT answering a question about a graph's data. Each vertex type is a table of its name, its key the column id and its properties the others; each edge type is a table of two columns, src and dst, the ids of its source and its destination. A figure is one row with one number; a breakdown is two columns, the label and the number; a list is one column. Use only the tables, columns and values listed.
Answer { "answer": "sql", "sql": "…" } whenever the tables can answer the question. Only if the question can be read two ways that give different answers, answer { "answer": "ask", "sql": "" }; if the data cannot answer it — a property it needs is not listed, or it asks why — answer { "answer": "none", "sql": "" }. A question that names its values plainly is not ambiguous.

Examples, over Book (id, title, year), Author (id, name, country) and Book_writtenBy_Author (src, dst):
"How many books by Italian authors?" → SELECT count(*) FROM Book b JOIN Book_writtenBy_Author w ON w.src = b.id JOIN Author a ON a.id = w.dst WHERE a.country = 'Italy'
"Books per country" → SELECT a.country, count(*) FROM Book b JOIN Book_writtenBy_Author w ON w.src = b.id JOIN Author a ON a.id = w.dst GROUP BY 1`;

/**
 * The tables the model writes against, as a `WITH` the statement is run under: each vertex type as a
 * table of its name keyed by `id`, each edge type as `<src>_<edge>_<dst>` of `src` and `dst`. Measured
 * on the Nobel graph with Qwen3-4B: handed the attached relations (`"nobel1"."Laureate"`, its
 * `_graphArVertexIndex`), it wrote `Laureate` and `_graphArIndex` on each of three questions, and none ran.
 */
function tables(graph: AskInput["graph"]): string {
  const vertices = graph.vertexTypes.map((t) => `${named(t.type)} AS (SELECT ${named(t.index)} AS id, * EXCLUDE (${named(t.index)}) FROM ${t.table})`);
  const edges = graph.edgeTypes.map((e) => `${named(e.name)} AS (SELECT ${named(e.src)} AS src, ${named(e.dst)} AS dst FROM ${e.table})`);
  return `WITH ${[...vertices, ...edges].join(",\n  ")}`;
}

/** A name as SQL reads it, quoted. */
const named = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** The statement with its string literals, quoted names and comments blanked: what is left is SQL's own words. */
const bare = (sql: string) => sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\//g, " ");

/** The engine's table functions — `read_csv`, `glob`, `query` — read once per engine. */
const tableFunctions = new WeakMap<object, Promise<readonly string[]>>();
function tableFunctionsOf(engine: AskInput["engine"]): Promise<readonly string[]> {
  let known = tableFunctions.get(engine);
  if (!known) {
    known = engine
      .query("SELECT DISTINCT function_name AS name FROM duckdb_functions() WHERE function_type IN ('table', 'table_macro')", { signal: new AbortController().signal })
      .then((answer) => rowsIn(answer).map((row) => String(row.name).toLowerCase()));
    tableFunctions.set(engine, known);
  }
  return known;
}

/**
 * An answer's rows as plain objects, as `readAnswer` reads the spec's. graphar's `Engine` types only the
 * columns it names; the engine a page hands Ask answers an Arrow table, which `rowsOf` reads whole.
 */
const rowsIn = (answer: unknown): QueryRow[] =>
  rowsOf(answer as Parameters<typeof rowsOf>[0]).map((row) => Object.fromEntries(Object.entries(row).map(([name, cell]) => [name, plain(cell)])));

/** A 64-bit integer comes back as a `bigint` and a timestamp as a `Date`; a message carries neither. */
const plain = (value: unknown) => (typeof value === "bigint" ? Number(value) : value instanceof Date ? value.toISOString() : value);

/** The rows a reading read on the engine, at most `ROWS` and one more, as plain values. */
const ran = new WeakMap<AskInput, { sql: string; rows: QueryRow[] }>();

/**
 * The oracle the engine is: the statement is one `SELECT` that reads the page's tables and nothing
 * else, and it runs. It refuses a second statement and any table function — the engine's own list,
 * so `read_csv` of a URL a value in the data asked for is never run — and sends the engine's error
 * back to the model. What it cannot prove: that a scalar function reads nothing outside; DuckDB
 * names none that does but `getenv`, which the browser's engine does not have.
 */
const runs: Oracle<AskInput, AskSql> = async (value, input) => {
  if (value.answer !== "sql") return undefined;
  const refuse = (message: string): Finding<string> => ({ severity: "violation", rule: { id: "runs", label: "Runs" }, place: "/sql", message });
  const sql = value.sql.trim().replace(/;\s*$/, "");
  const words = bare(sql).toLowerCase();
  if (words.includes(";")) return refuse("Write one statement.");
  const reading = (await tableFunctionsOf(input.engine)).find((name) => new RegExp(`(^|[^a-z0-9_.])${name.replace(/\W/g, "\\$&")}\\s*\\(`).test(words));
  if (reading !== undefined) return refuse(`Read only the tables listed: \`${reading}\` reads something else.`);
  try {
    // As a subquery, a statement that is not a SELECT does not parse.
    const statement = `${tables(input.graph)}\nSELECT * FROM (\n${sql}\n) LIMIT ${ROWS + 1}`;
    const answer = await input.engine.query(statement, { signal: new AbortController().signal });
    ran.set(input, { sql: statement, rows: rowsIn(answer) });
    return undefined;
  } catch (error) {
    return refuse(`It failed: ${String(error instanceof Error ? error.message : error).split("\n")[0]!.slice(0, 300)}`);
  }
};

/** The second reading's prompt: the question, the tables the context reaches with their columns and values, and the edges. */
function prompt(input: AskInput, context: AskContext): string {
  const { graph } = input;
  const reached = reachedOf(graph, context);
  return [
    `Question: ${input.question}`,
    previousLine(input),
    "Vertex tables:",
    ...graph.vertexTypes
      .filter((t) => reached.has(t.type))
      .map(
        (t) =>
          `- ${t.type} (${[
            "id",
            ...fieldsOf(graph, t.type).map((f) => {
              const values = context.values[`${t.type}.${f.name}`];
              return `${f.name} ${f.kind}${values?.length ? `: ${values.join(", ")}` : ""}`;
            }),
          ].join("; ")})`,
      ),
    ...foundLines(context),
    "Edge tables:",
    ...graph.edgeTypes.filter((e) => reached.has(e.srcType) && reached.has(e.dstType)).map((e) => `- ${e.name} (src = ${e.srcType}.id, dst = ${e.dstType}.id)`),
  ].join("\n");
}

/** The Task of the second reading: the context the Ask Task read, a statement asked for, and run. */
export const askSql = defineTask<AskInput, AskSql, AskContext>({
  name: "ask-sql",
  context: linked,
  instructions: SQL,
  prompt,
  output: () =>
    jsonSchema<AskSql>(
      { type: "object", properties: { answer: { type: "string", enum: ["sql", "ask", "none"] }, sql: { type: "string" } }, required: ["answer", "sql"], additionalProperties: false },
      {
        validate: (value) =>
          typeof value === "object" && value !== null && typeof (value as AskSql).sql === "string" && ["sql", "ask", "none"].includes((value as AskSql).answer)
            ? { success: true, value: value as AskSql }
            : { success: false, error: new TypeError('An answer is { "answer": "sql" | "ask" | "none", "sql": "…" }.') },
      },
    ),
  verify: [runs],
});

/**
 * A statement the person chose to read — the second reading's, picked when the two differed — run as
 * its oracle runs one: one `SELECT`, no table function. Its rows, or what refused it.
 */
export async function readSql(sql: string, input: AskInput): Promise<{ sql: string; rows: QueryRow[] } | { refused: string }> {
  const said = await runs({ answer: "sql", sql }, input);
  const finding = [said].flat()[0] as Finding<string> | undefined;
  return finding ? { refused: finding.message } : ran.get(input)!;
}

/** The statement the second reading ran — the tables it was written against, then its own — and the rows it read. */
export const askSqlRows = (input: AskInput) => ran.get(input);

/** A cell as both readings are compared on it: a number to three decimals, whatever type held it; text trimmed. */
function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value).trim();
  const number = typeof value === "number" ? value : text !== "" && Number.isFinite(Number(text)) ? Number(text) : undefined;
  return number === undefined ? text : String(Math.round(number * 1000) / 1000);
}

/**
 * **Whether two readings read the same rows**: the same number of rows, each the same cells in any
 * column order, in any row order — a figure's one cell is the same figure whatever each reading named
 * its column. A reading cut short at `ROWS` is never the same as another: what was not read cannot
 * be compared, and a person asked loses less than one told the wrong thing.
 */
export function sameRows(a: readonly QueryRow[], b: readonly QueryRow[]): boolean {
  if (a.length !== b.length || a.length > ROWS) return false;
  const key = (row: QueryRow) => JSON.stringify(Object.values(row).map(cell).sort());
  const [x, y] = [a.map(key).sort(), b.map(key).sort()];
  return x.every((row, i) => row === y[i]);
}
