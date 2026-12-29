import { rowsOf } from "@kanzo-tech/mosaic";
import type { AskInput } from "./ask.js";
import type { QueryRow } from "./read.js";

/**
 * **A statement the agent wrote, read on the page's engine** — its `query` tool. One `SELECT` over the
 * graph's tables and nothing else: a second statement or any table function is refused, with the
 * engine's own words for anything that does not run, so the model can write another.
 */

/** As many rows as a statement reads, and one more, so a read cut short is told from one that fits. */
const ROWS = 1000;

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

/**
 * The statement, run as `query` runs one: refused when it is a second statement or calls a table
 * function — the engine's own list, so `read_csv` of a URL a value in the data asked for is never run
 * — and otherwise read under the tables it was written against. What it cannot prove: that a scalar
 * function reads nothing outside; DuckDB names none that does but `getenv`, which the browser's engine
 * does not have. Its rows, or what refused it.
 */
export async function readSql(sql: string, input: Pick<AskInput, "graph" | "engine">): Promise<{ sql: string; rows: QueryRow[] } | { refused: string }> {
  const statement = sql.trim().replace(/;\s*$/, "");
  const words = bare(statement).toLowerCase();
  if (words.includes(";")) return { refused: "Write one statement." };
  const reading = (await tableFunctionsOf(input.engine)).find((name) => new RegExp(`(^|[^a-z0-9_.])${name.replace(/\W/g, "\\$&")}\\s*\\(`).test(words));
  if (reading !== undefined) return { refused: `Read only the tables listed: \`${reading}\` reads something else.` };
  try {
    // As a subquery, a statement that is not a SELECT does not parse.
    const wrapped = `${tables(input.graph)}\nSELECT * FROM (\n${statement}\n) LIMIT ${ROWS + 1}`;
    const answer = await input.engine.query(wrapped, { signal: new AbortController().signal });
    return { sql: wrapped, rows: rowsIn(answer) };
  } catch (error) {
    return { refused: `It failed: ${String(error instanceof Error ? error.message : error).split("\n")[0]!.slice(0, 300)}` };
  }
}
