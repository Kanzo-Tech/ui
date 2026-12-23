"use client";

import type { Graph } from "@kanzo-tech/graphar";
import { clauseLabel, GraphResolver, literal, relationOver, rowsOf, type Selection, type SelectionClause } from "@kanzo-tech/mosaic";
import type { Engine } from "@kanzo-tech/mosaic/engine";
import { plotRelation, TILE_ROWS, tileQuery } from "@kanzo-tech/analytics";
import type { QueryClient } from "@tanstack/react-query";
import { pageClauses, type Answer, type AnswerRelation, type UnansweredClause } from "./answer.js";

/** One row of an answer, plain enough to keep in a message. */
export type QueryRow = Record<string, unknown>;

/**
 * **What a `data-answer` part holds**: the answer, and — once it is read — the rows its tile reads,
 * every one of them, with the page's clauses it was read under and those it was not. Written twice
 * under one id: the answer, then the answer read.
 */
export interface AnswerOutput {
  readonly answer: Answer;
  /** The rows the tile reads; absent while they are read. */
  readonly rows?: readonly QueryRow[];
  /** The cap cut the rows short: these are the first. */
  readonly truncated?: boolean;
  /** The page's clauses the answer was read under, as a chip reads each. */
  readonly under?: readonly string[];
  /** The page's clauses the relation could not answer, which keep none of its rows. */
  readonly unanswered?: readonly UnansweredClause[];
}

/** A 64-bit integer comes back as a `bigint` and a timestamp as a `Date`; a message carries neither. */
const plain = (value: unknown) => (typeof value === "bigint" ? Number(value) : value instanceof Date ? value.toISOString() : value);

/** A page clause in the words the filter bar's chip uses for it. */
const wordsOf = (clause: SelectionClause) => clauseLabel(clause);

/** What an answer reads on the page: its statement, and the page's clauses it was and was not read under. */
interface AnswerPage {
  readonly engine: Pick<Engine, "query">;
  readonly graph: Graph;
  readonly selection?: Selection;
  readonly signal?: AbortSignal;
}

/**
 * The statement `answer` reads: its tile's rows (`tileQuery`, the dashboard's one compiler), under
 * the page's chips as its tiles read them.
 */
function statementOf(answer: Answer, about: AnswerRelation, page: Pick<AnswerPage, "graph" | "selection">) {
  const { graph, selection } = page;
  const resolver = selection?.resolver instanceof GraphResolver ? selection.resolver : new GraphResolver(graph);
  const relation = relationOver(graph, answer.pattern);
  const plotted = plotRelation(relation.table, { fields: about.fields, columns: about.columns });
  const clauses = pageClauses(selection?.clauses ?? [], about.columns, { relation, resolver });
  const none = clauses.unanswered.length > 0 ? [literal(false)] : [];
  // One more row than the cap, so a cut answer is told from one that fits exactly.
  const compiled = tileQuery(plotted.table, answer.tile, {
    fields: plotted.fields,
    relation,
    filter: [...clauses.predicates, ...none],
    limit: TILE_ROWS + 1,
  });
  if ("missing" in compiled) throw new Error(`The answer's pattern has no ${compiled.missing.join(", ")}.`);
  return { sql: String(compiled.rows), clauses };
}

/** The rows of a statement, read on the engine's own door, as plain values. */
async function readRows(engine: Pick<Engine, "query">, sql: string, signal: AbortSignal): Promise<QueryRow[]> {
  return rowsOf(await engine.query(sql, { signal })).map((row) => Object.fromEntries(Object.entries(row).map(([name, value]) => [name, plain(value)])));
}

function outputOf(answer: Answer, rows: readonly QueryRow[], clauses: ReturnType<typeof statementOf>["clauses"]): AnswerOutput {
  return {
    answer,
    rows: rows.slice(0, TILE_ROWS),
    truncated: rows.length > TILE_ROWS,
    under: clauses.answered.map(wordsOf),
    unanswered: clauses.unanswered.map(({ clause, missing }) => ({ clause: wordsOf(clause), missing })),
  };
}

/** The SQL `answer` is read with on the page's engine, under the page's chips: what Ask's steps show. */
export function answerSql(answer: Answer, about: AnswerRelation, page: Pick<AnswerPage, "graph" | "selection">): string {
  return statementOf(answer, about, page).sql;
}

/**
 * The rows `answer` reads on the page's engine, under the page's chips as its tiles read them — on the
 * engine's own door, not the coordinator's queue, which waits for a frame a hidden tab never fires
 * (`design/ai`). A clause the relation cannot answer keeps none of its rows, and is said.
 */
export async function readAnswer(answer: Answer, about: AnswerRelation, page: AnswerPage): Promise<AnswerOutput> {
  const { sql, clauses } = statementOf(answer, about, page);
  return outputOf(answer, await readRows(page.engine, sql, page.signal ?? new AbortController().signal), clauses);
}

/** Which engine or graph a read was made on, as a key can say it: a key is hashed as JSON, and neither is. */
const ids = new WeakMap<object, number>();
let idCount = 0;
export const keyOf = (of: object) => {
  let id = ids.get(of);
  if (id === undefined) ids.set(of, (id = ++idCount));
  return id;
};

/**
 * `readAnswer` as a query on the host's `QueryClient` (`design/reads`): keyed by the engine and
 * the statement, which holds the page's clauses, so the same answer under the same chips reads once.
 * It never retries and is kept for the page's life; a failure is not kept. The chat's signal cancels
 * the query, and the read ends with the signal's reason, as a read on the engine's door would.
 */
export async function readAnswerQuery(client: QueryClient, answer: Answer, about: AnswerRelation, page: AnswerPage): Promise<AnswerOutput> {
  const { engine, signal } = page;
  signal?.throwIfAborted();
  const { sql, clauses } = statementOf(answer, about, page);
  const queryKey = ["@kanzo-tech/ai", "answer", keyOf(engine), sql];
  const cancel = () => void client.cancelQueries({ queryKey, exact: true });
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const rows = await client.fetchQuery({
      queryKey,
      queryFn: ({ signal: read }) => readRows(engine, sql, read),
      retry: false,
      staleTime: Infinity,
      gcTime: Infinity,
    });
    return outputOf(answer, rows, clauses);
  } catch (thrown) {
    signal?.throwIfAborted();
    throw thrown;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}
