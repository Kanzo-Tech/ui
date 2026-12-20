"use client";

import type { Relation, TableExpr } from "@kanzo-tech/mosaic";
import { useMemo } from "react";
import { useKeyed } from "@kanzo-tech/ui";
import { chartTableKey } from "./chart-spec.js";
import { tileQuery, type Tile, type TileQuery } from "./dashboard-spec.js";
import type { FieldStat } from "./field-stats.js";
import { useRelation, type RelationExpr } from "./mosaic-provider.js";

/**
 * A tile on the page, compiled once (`tileQuery`) against the relation its part is pointed at: what a
 * chart's marks, a figure and a table read. The relation as the page knows it comes back beside it, so
 * a part reading the narrowed SQL is still a client of that relation.
 */
export function useTile(expr: RelationExpr, tile: Tile, fields: readonly FieldStat[]): { query: TileQuery; relation: Relation | null; table: TableExpr } {
  const read = useRelation(expr);
  const table = useKeyed(() => read.table!, chartTableKey(read.table!));
  const relation = useKeyed(() => read.relation, read.relation?.key);
  // What the tile reads, without what only names or places it.
  const reads = useKeyed(() => tile, JSON.stringify({ ...tile, id: undefined, title: undefined, span: undefined, origin: undefined, widths: undefined, unit: undefined, xTitle: undefined, yTitle: undefined, showBase: undefined, showExcluded: undefined, format: undefined, scale: undefined, min: undefined, max: undefined, zero: undefined, legend: undefined }));
  const query = useMemo(() => tileQuery(table, reads, { fields, relation }), [table, reads, fields, relation]);
  return { query, relation: read.relation, table };
}
