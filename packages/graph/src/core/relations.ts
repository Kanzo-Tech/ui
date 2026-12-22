import type { EdgeType, Graph } from "@kanzo-tech/graphar";
import { Query, column, count, eq, float64, literal, min, verbatim } from "@kanzo-tech/mosaic";
import type { Engine } from "@kanzo-tech/mosaic/engine";
import { ask, firstOf, identityOf, localName, readTitles, tableOf, titleColumn } from "./source";

/**
 * One way out of a vertex: the vertices across one edge type, at its other end. `type` is the other
 * end's vertex type, and `out` whether the vertex is the edge's source.
 * `one` is the vertex across it and its text when there is exactly one, and `null` otherwise.
 */
export interface Related {
  readonly edge: EdgeType;
  readonly type: string;
  readonly out: boolean;
  readonly count: number;
  readonly one: { readonly vertex: number; readonly text: string } | null;
}

/** Every end of an edge type a vertex of `type` sits at; a type linked to itself, from both ends. */
const endsOf = (graph: Graph, type: string) =>
  graph.edgeTypes.flatMap((edge) => [
    ...(edge.srcType === type ? [{ edge, out: true, type: edge.dstType }] : []),
    ...(edge.dstType === type ? [{ edge, out: false, type: edge.srcType }] : []),
  ]);

/** An end's edges whose near end is the vertex at `index` of its type. */
const across = (graph: Graph, end: { edge: EdgeType; out: boolean }, index: number) =>
  Query.from(verbatim(`(${graph.links(end.edge.name).sql})`)).where(eq(column(end.out ? "src" : "dst"), literal(index)));

/**
 * **A vertex's relations, counted** — one statement over every edge type its type sits at, `Graph.links`
 * run and narrowed to the vertex, and the text of each relation's one vertex, where it has one, by
 * {@link readTitles}. A relation with no vertex across it is left out.
 */
export async function readRelations(engine: Engine, graph: Graph, vertex: number, title: string | undefined, signal?: AbortSignal): Promise<Related[]> {
  const at = tableOf(graph, vertex);
  const ends = at ? endsOf(graph, at.type.type) : [];
  if (!at || ends.length === 0) return [];
  const index = vertex - at.first;
  const far = (out: boolean) => column(out ? "dst" : "src");
  const answer = await ask(
    engine,
    Query.unionAll(ends.map((end, i) => across(graph, end, index).select({ end: literal(i), n: float64(count()), one: float64(min(far(end.out))) }))),
    signal,
  );
  const counted = Array.from({ length: answer.numRows }, (_, row) => {
    const end = ends[Number(answer.getChild("end")?.get(row))]!;
    const n = Number(answer.getChild("n")?.get(row));
    return { end, n, one: n === 1 ? firstOf(graph, end.type) + Number(answer.getChild("one")?.get(row)) : null };
  });
  const titles = await readTitles(engine, graph, counted.flatMap(({ one }) => (one === null ? [] : [one])), title, signal);
  return counted
    .filter(({ n }) => n > 0)
    .sort((a, b) => ends.indexOf(a.end) - ends.indexOf(b.end))
    .map(({ end, n, one }) => {
      const type = graph.vertexTypes.find((t) => t.type === end.type)!;
      const text = one === null ? "" : (titles.get(one) ?? "");
      const named = titleColumn(type, title) === identityOf(type) ? localName(text) : text;
      return { edge: end.edge, type: end.type, out: end.out, count: n, one: one === null ? null : { vertex: one, text: named } };
    });
}

/** The vertices across one of a vertex's relations, as global ids. */
export async function readRelated(engine: Engine, graph: Graph, vertex: number, related: Related, signal?: AbortSignal): Promise<number[]> {
  const at = tableOf(graph, vertex);
  const end = at && endsOf(graph, at.type.type).find((e) => e.edge === related.edge && e.out === related.out);
  if (!at || !end) return [];
  const answer = await ask(engine, across(graph, end, vertex - at.first).select({ id: float64(column(end.out ? "dst" : "src")) }), signal);
  const first = firstOf(graph, end.type);
  return Array.from(answer.getChild("id")?.toArray() ?? [], (id) => first + Number(id));
}
