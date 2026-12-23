import { isTemporal, type Graph } from "@kanzo-tech/graphar";
import { Query, column, count, float64, sql, sum, verbatim } from "@kanzo-tech/mosaic";
import type { Engine } from "@kanzo-tech/mosaic/engine";
import { ask, propertyOf, tableOf, type VertexDetail } from "./source";

/** A figure's place among its type's: `rank` of `of`, the biggest first, ties sharing the higher place. */
export interface Rank {
  readonly rank: number;
  readonly of: number;
}

/**
 * **Where each of a vertex's figures stands among its type's** — Graphext's histogram with the value
 * marked, read as one number: for every numeric field, how many of the type's vertices carry it and how
 * many carry more, in one statement over the type's table. A date is not a figure, and a field the
 * vertex leaves empty has no place.
 */
export async function readRanks(engine: Engine, graph: Graph, detail: VertexDetail, signal?: AbortSignal): Promise<Map<string, Rank>> {
  const at = tableOf(graph, detail.vertex);
  const figures = at
    ? detail.fields.filter(({ name, value }) => {
        const property = propertyOf(at.type, name);
        return ((typeof value === "number" && Number.isFinite(value)) || typeof value === "bigint") && property !== undefined && !property.primary && !isTemporal(property);
      })
    : [];
  if (!at || figures.length === 0) return new Map();
  const select = Object.fromEntries(
    figures.flatMap(({ name, value }, i) => [
      [`of${i}`, float64(count(column(name)))],
      [`above${i}`, float64(sum(sql`CASE WHEN ${column(name)} > ${verbatim(String(value))} THEN 1 ELSE 0 END`))],
    ]),
  );
  const answer = await ask(engine, Query.select(select).from(verbatim(at.type.table)), signal);
  return new Map(
    figures.map(({ name }, i) => [name, { rank: Number(answer.getChild(`above${i}`)?.get(0) ?? 0) + 1, of: Number(answer.getChild(`of${i}`)?.get(0) ?? 0) }]),
  );
}
