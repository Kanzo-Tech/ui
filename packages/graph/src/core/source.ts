import type { EdgeType, Graph, Property, VertexType } from "@kanzo-tech/graphar";
import { Query, and, cast, clauseColumns, clauseMatch, column, count, float64, isIn, length, literal, not, sql, sum, verbatim, type ExprNode, type FilterExpr, type Relation } from "@kanzo-tech/mosaic";
import { type Engine } from "@kanzo-tech/mosaic/engine";
import { isYear, yearOf } from "./years";

/**
 * **What the graph reads.** The host attaches the graph and hands its `Graph` over; a vertex's row
 * and the links are the SQL the `Graph` answers — `vertex`, `links` — run here on the page's
 * engine, and a batch of titles is one statement per type over {@link typeRows}; and every column a statement here names is one the `Graph` named: a type's `table` and
 * `index`, a property's `name`. Nothing here knows the format. The search is a statement here: the
 * palette keeps a type, matches a column of any type, and counts inside the subset, in one statement.
 *
 * What is the graph's own is the one number per vertex a GPU buffer and a semi-join across types
 * need: the global id, `dense_id`, a type's first id plus the vertex's index within its type, the
 * types in the graph's order. GraphAr defines no id across types; this is kanzo-ui's arithmetic, kept
 * here and nowhere else, and the union of every vertex under it (`verticesOf`).
 */

/** The global id, the key the canvas and its clauses read every vertex by. */
export const KEY = "dense_id";

/** The name the union of every vertex goes by: the relation the canvas reads and publishes on. */
export const VERTICES = "vertices";

/** A vertex type and the first global id of its vertices: they run `first … first + count − 1`. */
export interface Placed {
  readonly type: VertexType;
  readonly first: number;
}

const placings = new WeakMap<Graph, readonly Placed[]>();

/** Every vertex type with its first global id, in the graph's order. */
export function placed(graph: Graph): readonly Placed[] {
  let found = placings.get(graph);
  if (!found) {
    let first = 0;
    found = graph.vertexTypes.map((type) => {
      const at = { type, first };
      first += type.count;
      return at;
    });
    placings.set(graph, found);
  }
  return found;
}

/** Every vertex, every type: global ids run `0 … size − 1`. */
export const sizeOf = (graph: Graph): number => graph.vertexTypes.reduce((size, type) => size + type.count, 0);

/** The vertex type a global id falls in, with its first id. */
export function tableOf(graph: Graph, vertex: number): Placed | undefined {
  return placed(graph).find(({ type, first }) => vertex >= first && vertex < first + type.count);
}

/** A type's first global id. */
export const firstOf = (graph: Graph, type: string): number => placed(graph).find((p) => p.type.type === type)?.first ?? 0;

/** A type's property by name. */
export const propertyOf = (type: VertexType | EdgeType, name: string): Property | undefined => type.properties.find((p) => p.name === name);

/** The property a vertex is told apart by — its type's primary key — or `undefined` where it has none. */
export const identityOf = (type: VertexType): string | undefined => type.properties.find((p) => p.primary)?.name;

/**
 * An identity's local name — what follows its last `#` or `/`: RDF's syntactic split of an IRI, not
 * a guess. An identity that is no IRI answers itself.
 */
export const localName = (identity: string) => /[^#/]+(?=[#/]*$)/.exec(identity)?.[0] ?? identity;

/**
 * A type's rows under the global id: `dense_id`, then every property by its own name, a year as its
 * integer (`yearOf`). Every reader of a type reads it here — the canvas's kept ids, the search, the
 * titles, the union — so a clause published on one relation binds on all of them: the Timeline's
 * brush over a year is `BETWEEN` two numbers, and a type read raw kept the year as GraphAr's text
 * (`Cannot mix values of type VARCHAR and DECIMAL in BETWEEN`).
 */
export function typeRows({ type, first }: Placed): Query {
  const properties = Object.fromEntries(type.properties.map((p) => [p.name, isYear(p) ? yearOf(p.name) : p.name]));
  return Query.select({ [KEY]: cast(sql`${first} + ${column(type.index)}`, "UINTEGER") }, properties).from(verbatim(type.table));
}

/**
 * **Every vertex as one relation of the page** — each type's rows under the global id, with every
 * property some type has (`NULL` in a type without it; one two types type differently is left out),
 * carrying each type's vertex as its index where the row is of it. A clause on any relation crosses
 * into it by type, and one on it into any relation that carries a vertex. One graph's is one object,
 * so a part handed it — `<ChartTimeline relation={verticesOf(graph)} />` — reads the canvas's relation.
 */
export function verticesOf(graph: Graph): Relation {
  let found = unions.get(graph);
  if (!found) unions.set(graph, (found = unionOf(graph)));
  return found;
}

const unions = new WeakMap<Graph, Relation>();

function unionOf(graph: Graph): Relation {
  // A column the types share is one column of one type; a year is its integer already (`typeRows`),
  // and still a year, so a year in one type and text in another is no column of the union.
  const types = new Map<string, string | null>();
  for (const { properties } of graph.vertexTypes) {
    for (const property of properties) {
      const type = isYear(property) ? "year" : property.type;
      const seen = types.get(property.name);
      types.set(property.name, seen === undefined || seen === type ? type : null);
    }
  }
  const names = [...types].flatMap(([name, type]) => (type === null || name === KEY ? [] : [name]));
  const table = Query.unionAll(
    placed(graph).map((at) =>
      Query.select({ [KEY]: KEY, ...Object.fromEntries(names.map((c) => [c, !propertyOf(at.type, c) ? literal(null) : c])) }).from(typeRows(at)),
    ),
  );
  const vertices = placed(graph).map(({ type, first }) => ({
    type: type.type,
    index: sql`CASE WHEN ${column(KEY)} BETWEEN ${first} AND ${first + type.count - 1} THEN ${column(KEY)} - ${first} END`,
  }));
  return { key: VERTICES, table, vertices, roots: vertices };
}

/** One column of an answer, by name, as its own array. */
export interface Answer {
  readonly numRows: number;
  getChild(name: string): { toArray(): ArrayLike<unknown>; get(index: number): unknown } | null;
}

/** What a read handed no signal waits on: one that never aborts. */
const UNSTOPPED = new AbortController().signal;

/**
 * Run `query` on the engine, in columns: a Mosaic query, or the SQL a `Graph` read answers. An abort
 * while it waits its turn means it is never sent; while it runs, the engine interrupts it; either
 * way the call rejects with the signal's reason.
 */
export function ask(engine: Engine, query: Query | string, signal: AbortSignal = UNSTOPPED): Promise<Answer> {
  return engine.query(String(query), { signal });
}

/**
 * Each type's rows of `select`, in the global id's order — the type's slice of every buffer. A type
 * that lacks a selected property answers `null` for it, so one statement shape serves every type.
 */
export async function readColumns(
  engine: Engine,
  graph: Graph,
  select: readonly string[],
  signal?: AbortSignal,
): Promise<{ table: Placed; answer: Answer }[]> {
  return Promise.all(
    placed(graph).map(async (table) => {
      const projection = Object.fromEntries(select.map((c) => [c, propertyOf(table.type, c) ? c : literal(null)]));
      const answer = await ask(engine, Query.select(projection).from(typeRows(table)).orderby(KEY), signal);
      return { table, answer };
    }),
  );
}

/** `[src, dst, …]` in global ids over every edge type, as cosmos.gl takes links: `Graph.links`, run and placed. */
export async function readLinks(engine: Engine, graph: Graph, signal?: AbortSignal): Promise<Float32Array> {
  const read = await Promise.all(graph.edgeTypes.map((edge) => ask(engine, graph.links(edge.name).sql, signal)));
  const links = new Float32Array(2 * read.reduce((sum, answer) => sum + answer.numRows, 0));
  let at = 0;
  graph.edgeTypes.forEach((edge, e) => {
    const answer = read[e]!;
    const src = answer.getChild("src")!.toArray();
    const dst = answer.getChild("dst")!.toArray();
    const [from, to] = [firstOf(graph, edge.srcType), firstOf(graph, edge.dstType)];
    for (let i = 0; i < answer.numRows; i++) {
      links[at++] = from + Number(src[i]);
      links[at++] = to + Number(dst[i]);
    }
  });
  return links;
}

/** The property a vertex's text is read from: `title` where its type has it, else its identity. */
export const titleColumn = (type: VertexType, title: string | undefined): string | undefined =>
  title !== undefined && propertyOf(type, title) ? title : identityOf(type);

/** One vertex's properties, in its type's order. */
export interface VertexDetail {
  readonly vertex: number;
  /** The vertex type it belongs to. */
  readonly table: string;
  readonly fields: readonly { readonly name: string; readonly value: unknown }[];
}

/** One vertex's properties: `Graph.vertex`, by its type and its index within it, run. */
export async function readVertex(engine: Engine, graph: Graph, vertex: number, signal?: AbortSignal): Promise<VertexDetail | null> {
  const at = tableOf(graph, vertex);
  if (!at) return null;
  const answer = await ask(engine, graph.vertex(at.type.type, vertex - at.first).sql, signal);
  if (answer.numRows === 0) return null;
  return { vertex, table: at.type.type, fields: at.type.properties.map(({ name }) => ({ name, value: answer.getChild(name)?.get(0) ?? null })) };
}

/**
 * The text of a few vertices, by id — a label's, a hover card's: **one statement per vertex type**,
 * each type's titles read by their global ids from {@link typeRows}.
 *
 * It was one `Graph.vertex` per id, and that is what a label level asks for at once: Top's and
 * Visible's budgets, a hundred and fifty statements and more, every one a scan of its type's files.
 * The engine runs one statement at a time, in the order asked, so a filter's count or a chart's read
 * asked behind them waited for all of them: on CI's software GPU, ~0.8 s each, keasy's Filters readout
 * sat on *Counting…* for over a minute after the view switched to Graph (2026-12-14). One read per
 * type is one place in that queue. What would reverse it: a type whose title read by `IN` costs more
 * than the per-id reads did, which DuckDB's filter pushdown into the scan rules out.
 */
export async function readTitles(
  engine: Engine,
  graph: Graph,
  vertices: readonly number[],
  title: string | undefined,
  signal?: AbortSignal,
): Promise<Map<number, string>> {
  const found = new Map<number, string>();
  const byType = new Map<Placed, { property: string; ids: number[] }>();
  for (const vertex of vertices) {
    const at = tableOf(graph, vertex);
    const property = at && titleColumn(at.type, title);
    if (!at || property === undefined) continue;
    const entry = byType.get(at) ?? { property, ids: [] };
    entry.ids.push(vertex);
    byType.set(at, entry);
  }
  await Promise.all(
    [...byType].map(async ([at, { property, ids }]) => {
      const query = Query.select({ [KEY]: KEY, title: property })
        .from(typeRows(at))
        .where(isIn(column(KEY), ids.map((id) => literal(id))));
      const answer = await ask(engine, query, signal);
      const key = answer.getChild(KEY);
      const text = answer.getChild("title");
      for (let row = 0; row < answer.numRows; row++) found.set(Number(key?.get(row)), String(text?.get(row) ?? ""));
    }),
  );
  return found;
}

/**
 * **A search, as typed** — Neo4j Bloom's prefixes over Cosmograph's search. `type:<Type>` keeps a
 * vertex type by name; `<property>:<value>` keeps the vertices whose property contains the value;
 * every other word is text the vertex's `title` — or its type's identity — must contain. A word is
 * a prefix only when what precedes its colon is `type` or a property some vertex type has, so an IRI
 * typed whole stays text.
 */
export interface VertexQuery {
  readonly text: string;
  /** Vertex types, by name; none is every type. */
  readonly types: readonly string[];
  /** Properties and what each must contain, every one of them. */
  readonly fields: readonly { readonly column: string; readonly value: string }[];
}

const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;

/** `input` read as a {@link VertexQuery}. A prefix with nothing after its colon yet asks for nothing. */
export function parseQuery(input: string, graph: Graph): VertexQuery {
  const text: string[] = [];
  const types: string[] = [];
  const fields: { column: string; value: string }[] = [];
  for (const word of input.trim().split(/\s+/)) {
    const [, key = "", value = ""] = /^([^:]+):(.*)$/.exec(word) ?? [];
    if (same(key, "type")) {
      if (value !== "") types.push(value);
    } else if (key !== "" && graph.vertexTypes.some((type) => type.properties.some((p) => same(p.name, key)))) {
      if (value !== "") fields.push({ column: key, value });
    } else if (word !== "") {
      text.push(word);
    }
  }
  return { text: text.join(" "), types, fields };
}

/**
 * **The clause rule**: a type answers a clause when its rows have every column the clause names — a
 * semi-join on the key names that alone, so every type answers it.
 */
export function answers({ type }: Placed, clause: ExprNode): boolean {
  return clauseColumns(clause).every((c) => c === KEY || propertyOf(type, c) !== undefined);
}

/** The clauses of a predicate, as a list: a selection's `predicate` answers one, many or none. */
export function clausesOf(filter: FilterExpr | null | undefined): ExprNode[] {
  // What a selection publishes is a node per clause; a predicate is never a bare string or boolean here.
  return (Array.isArray(filter) ? filter : [filter]).filter((c) => c !== undefined && c !== null) as ExprNode[];
}

/**
 * `expr` contains `value`, case-insensitively: Mosaic's own `contains` match, the predicate
 * `ChartSearch` publishes, so the graph's search and a chart's mean one thing by "contains". The
 * column is cast to text first, because a vertex's number or date is searched as it is printed.
 */
const contains = (expr: ExprNode | string, value: string): ExprNode =>
  clauseMatch(cast(expr, "VARCHAR"), value, { source: SEARCHED, method: "contains" }).predicate as ExprNode;

/** The clause's source: a predicate built here is read for its SQL and never published. */
const SEARCHED = {};

/**
 * Every vertex `query` keeps — `id`, `text`, `key` and `type` — as one `UNION ALL` over each type's
 * rows that can answer it, with `inside` saying whether the subset keeps it: every clause, by the
 * clause rule, so a type that cannot answer one of them is wholly outside. A type outside `types`,
 * without a property a field names, or with no text to match free text against, is not asked, and
 * `null` is no type left to ask.
 */
function matching(graph: Graph, query: VertexQuery, title: string | undefined, subset: readonly ExprNode[]): Query | null {
  const selects = placed(graph).flatMap((at) => {
    const { type } = at;
    if (query.types.length > 0 && !query.types.some((name) => same(name, type.type))) return [];
    const fields = query.fields.map((field) => ({ name: type.properties.find((p) => same(p.name, field.column))?.name, value: field.value }));
    if (fields.some((field) => field.name === undefined)) return [];
    const named = titleColumn(type, title);
    if (named === undefined && query.text !== "") return [];
    const text = named === undefined ? literal(null) : cast(named, "VARCHAR");
    const identity = identityOf(type);
    const where = [...(query.text === "" ? [] : [contains(text, query.text)]), ...fields.map((field) => contains(field.name as string, field.value))];
    // A clause the type cannot answer keeps none of it (`design/crossfilter#formal-semantics`).
    const inside = subset.length === 0 ? literal(true) : subset.every((clause) => answers(at, clause)) ? and(...subset) : literal(false);
    return [
      Query.select({ id: float64(KEY), text, key: identity === undefined ? literal(null) : cast(identity, "VARCHAR"), type: literal(type.type), inside })
        .from(typeRows(at))
        .where(where),
    ];
  });
  return selects.length === 0 ? null : Query.unionAll(selects);
}

/**
 * What a search answered: the first matches, and how many it found, in all and per type. A match
 * carries its identity as `key` beside its `text`, because a title is not unique and fifty rows
 * reading "scout" are one row fifty times until something tells them apart.
 */
export interface Found {
  readonly matches: readonly { readonly id: number; readonly text: string; readonly key: string; readonly type: string }[];
  readonly total: number;
  readonly byType: ReadonlyMap<string, number>;
  /** How many matches the subset leaves out: found, but not listed. */
  readonly outside: number;
}

/**
 * **The first `limit` vertices `query` keeps inside `subset`**, shortest text first — one statement,
 * whose counts are windows, taken before the `LIMIT` applies: the matches inside, per type and in
 * all, and how many the subset leaves out. The inside rows sort first, so a search with none inside
 * still answers a row to count the outside from. Nothing is read until the reader types.
 */
export async function searchVertices(
  engine: Engine,
  graph: Graph,
  { query, title, limit, subset }: { query: VertexQuery; title?: string; limit: number; subset: readonly ExprNode[] },
  signal?: AbortSignal,
): Promise<Found> {
  const union = matching(graph, query, title, subset);
  if (union === null) return { matches: [], total: 0, byType: new Map(), outside: 0 };
  // As a number: Arrow hands a boolean column back bit-packed.
  const one = float64(sql`CASE WHEN inside THEN 1 ELSE 0 END`);
  const answer = await ask(
    engine,
    Query.select("id", "text", "key", "type", {
      inside: one,
      per: float64(count().partitionby("type", "inside")),
      total: float64(sum(one).window()),
      all: float64(count().window()),
    })
      .from(union)
      .orderby(not("inside"), length("text"), "text", "id")
      .limit(limit),
    signal,
  );
  const at = (name: string, i: number) => answer.getChild(name)?.get(i) ?? null;
  const byType = new Map<string, number>();
  const matches: Found["matches"][number][] = [];
  for (let i = 0; i < answer.numRows; i++) {
    if (!Number(at("inside", i))) continue;
    byType.set(String(at("type", i)), Number(at("per", i)));
    matches.push({ id: Number(at("id", i)), text: String(at("text", i) ?? ""), key: String(at("key", i) ?? ""), type: String(at("type", i)) });
  }
  if (answer.numRows === 0) return { matches, total: 0, byType, outside: 0 };
  const total = Number(at("total", 0));
  return { matches, total, byType, outside: Number(at("all", 0)) - total };
}

/**
 * The names `query` uses, as the graph spells them: a vertex type or a property is written in any
 * case or accent, and a clause compares exactly. A type or a property the graph does not have is
 * left out, and keeps nothing on its own: {@link parseQuery} only reads a field some type has.
 */
export function spelled(graph: Graph, query: VertexQuery): VertexQuery {
  const types = query.types.flatMap((name) => graph.vertexTypes.filter((t) => same(t.type, name)).map((t) => t.type));
  const fields = query.fields.flatMap((field) => {
    const property = graph.vertexTypes.flatMap((t) => t.properties).find((p) => same(p.name, field.column));
    return property ? [{ column: property.name, value: field.value }] : [];
  });
  return { text: query.text, types: query.types.length > 0 && types.length === 0 ? [""] : types, fields };
}
