import type { Graph } from "@kanzo-tech/graphar";
import { MosaicClient, type ClauseSource, Query, cast, clauseAntiJoin, clauseSemiJoin, float64, literal, onRelation, queryFailure, type FilterExpr, type Relation, type RelationClient, type Selection } from "@kanzo-tech/mosaic";
import { KEY, VERTICES, answers, clausesOf, placed, propertyOf, titleColumn, typeRows, verticesOf, type Answer } from "./source";

/**
 * **The graph as a client of the engine's coordinator** — one Mosaic client, like every chart beside
 * it, reading `vertices`: every vertex as one relation (`verticesOf`). The coordinator hands it the page's
 * predicate, minus the clause the graph published itself, with every clause published on another
 * relation already crossed into `vertices` by the page's resolver; it answers with the keys that
 * survive, and the canvas greys out the rest on the GPU.
 * No predicate is translated, no position is uploaded again, and the query runs on the coordinator's
 * one connection, through its cache — Cosmograph's crossfilter, on our stack.
 */
/** The answer that clears the filter. */
const UNFILTERED = Query.select({ id: cast(literal(null), "DOUBLE") });
/** The answer that keeps nothing: no rows, where the unfiltered answer has one. */
const NOTHING = Query.select({ id: cast(literal(null), "DOUBLE") }).where(literal(false));

export class GraphClient extends MosaicClient implements RelationClient {
  /** What the page's resolver crosses every other relation's clauses into: the graph's vertices, once there is a graph. */
  get relation(): Relation | null {
    return this.#vertices();
  }
  #structure: () => Graph | null;
  #vertices: () => Relation | null;
  #kept: (ids: Float64Array | null) => void;
  #fail: (error: unknown) => void;
  #cleared: () => void;

  constructor(
    filterBy: Selection | undefined,
    structure: () => Graph | null,
    vertices: () => Relation | null,
    kept: (ids: Float64Array | null) => void,
    fail: (error: unknown) => void,
    cleared: () => void,
  ) {
    super(filterBy);
    this.#structure = structure;
    this.#vertices = vertices;
    this.#kept = kept;
    this.#fail = fail;
    this.#cleared = cleared;
  }

  /**
   * The graph's clause was retracted where it was published — a chip's remove, a page's "Clear" —
   * and mosaic-core calls its source back: the pick goes from the canvas too.
   */
  reset(): void {
    this.#cleared();
  }

  /**
   * Not stable: the answer is a set of ids, not a group-by a pre-aggregate could stand in for. And
   * Mosaic's pre-aggregator calls `query()` with no filter to analyse a client — false keeps it away.
   */
  override get filterStable(): boolean {
    return false;
  }

  /**
   * The surviving ids — or, with nothing to filter by, {@link UNFILTERED}: one row whose id is
   * `NULL`, which no key is. The answer says which it is, so two statements in flight can
   * never be read as each other's.
   */
  override query(filter?: FilterExpr | null): Query {
    const clauses = clausesOf(filter);
    const structure = this.#structure();
    if (!structure || clauses.length === 0) return UNFILTERED;
    // The clause rule (`design/crossfilter#formal-semantics`): a table answers a clause when it
    // has every column the clause names, and a clause a table cannot answer keeps none of it — so a
    // table is asked only when it answers every clause, and asked under all of them. When none does,
    // nothing is kept: an answer with no rows, which is not the unfiltered one.
    const asked = placed(structure).filter((t) => clauses.every((clause) => answers(t, clause)));
    if (asked.length === 0) return NOTHING;
    return Query.unionAll(
      asked.map((t) =>
        Query.select({ id: float64(KEY) })
          .from(typeRows(t))
          .where(clauses),
      ),
    );
  }

  override queryResult(data: unknown): this {
    // Not `numbers`: `NOTHING`'s one null is the sentinel, which a coercion would read as vertex 0,
    // and the survivors can be every vertex, read as the typed array Arrow holds.
    const ids = ((data as Answer).getChild("id")?.toArray() ?? []) as ArrayLike<number | null>;
    this.#kept(ids.length === 1 && ids[0] === null ? null : Float64Array.from(ids as ArrayLike<number>));
    return this;
  }

  override queryError(error: Error): this {
    this.#fail(queryFailure(error));
    return this;
  }
}

/**
 * **A pick, published** — `key IN (ids)` from `source`, labelled for its chip, on the selection the
 * graph filters by; with `excludes`, `NOT (key IN (ids))`, the vertices it leaves out. Either is said
 * to be on `vertices`, so the page crosses it into every other relation by key. One clause per
 * source: a source that picks again replaces its own clause, and two sources intersect. The canvas's
 * own gestures publish from the graph's client, which the crossfilter exempts, so the graph asks
 * nothing for them and narrows what the page keeps by them itself (`keptOf`); a pick from anywhere
 * else — a search, a rule, an answer — filters the graph like any other clause. `null` withdraws the
 * source's clause; an empty list is a clause, and keeps nothing (`design/crossfilter`).
 */
export function publish(
  selection: Selection,
  relation: Relation,
  source: ClauseSource,
  key: string,
  ids: readonly number[] | null,
  label: string,
  excludes = false,
): void {
  const clause = excludes ? clauseAntiJoin(key, ids, { source, label }) : clauseSemiJoin(key, ids, { source, label });
  selection.update(onRelation(clause, relation));
}

/**
 * **What the search filters by, as a relation of the page** — every vertex under the global id, with
 * `text`, what free text is matched against (the type's {@link titleColumn}), `type`, its vertex
 * type, and every property any type has, as text: the columns the search's clauses name. It is a
 * relation of its own and not {@link verticesOf}, because `text` is a different column in each type,
 * which no clause on a type's own rows could name. A clause on it crosses into the canvas and every
 * other relation by vertex, as any clause does. A property named `text` or `type` cannot be searched
 * by column; those names are the search's.
 */
export function searchedOf(graph: Graph, title: string | undefined): Relation {
  let byTitle = searched.get(graph);
  if (!byTitle) searched.set(graph, (byTitle = new Map()));
  let found = byTitle.get(title);
  if (!found) byTitle.set(title, (found = searchedRelation(graph, title)));
  return found;
}

const searched = new WeakMap<Graph, Map<string | undefined, Relation>>();

function searchedRelation(graph: Graph, title: string | undefined): Relation {
  const names = [...new Set(graph.vertexTypes.flatMap((type) => type.properties.map((p) => p.name)))].filter((name) => ![KEY, "text", "type"].includes(name));
  const text = (named: string | undefined) => (named === undefined ? literal(null) : cast(named, "VARCHAR"));
  const table = Query.unionAll(
    placed(graph).map((at) =>
      Query.select({
        [KEY]: KEY,
        text: text(titleColumn(at.type, title)),
        type: literal(at.type.type),
        ...Object.fromEntries(names.map((name) => [name, text(propertyOf(at.type, name)?.name)])),
      }).from(typeRows(at)),
    ),
  );
  const { vertices, roots } = verticesOf(graph);
  return { key: `${VERTICES}/searched/${title ?? ""}`, table, vertices, roots };
}
