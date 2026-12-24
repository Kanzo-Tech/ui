"use client";

import { useMosaic } from "@kanzo-tech/mosaic/react";
import { queryFailure, makeClient, type MosaicClient, type Relation, type RelationClient, type Selection, Query, type FilterExpr } from "@kanzo-tech/mosaic";
import { internalCoordinatorOf } from "@kanzo-tech/mosaic/engine";
import { useEffect, useRef, useState } from "react";
import { useKeyed } from "@kanzo-tech/ui";
import { useClientsEnabled, useReading } from "./mosaic-provider.js";

/**
 * Read a relation from the same coordinator the charts use, and follow the same crossfilter.
 *
 * A dashboard always has something that is not a plot — a KPI, a readout, a table — and it has to
 * move with the brush like everything else. Doing that by hand means connecting a `MosaicClient`,
 * and a widget that instead runs a plain `coordinator.query()` in an effect reports **unfiltered**
 * totals sitting next to filtered charts, which reads as a bug in the crossfilter.
 */

export type ChartQueryRow = Record<string, unknown>;

export interface ChartQueryOptions {
  /** Builds the query from the crossfilter predicate; return `null` to ask for nothing. */
  query: (filter: FilterExpr) => Query | null;
  /** What to filter by. Defaults to the page's selection; `null` reads the full relation. */
  filterBy?: Selection | null;
  /**
   * The relation the query reads, as the page knows it: what a clause published on another
   * relation is crossed into. Defaults to the enclosing `MosaicClients`'s; with none, every clause
   * reaches the query as it was published.
   */
  relation?: Relation | null;
  /** Rebuilds the client — and re-runs the query — when an entry changes. */
  deps?: readonly unknown[];
}

export interface ChartQueryResult {
  /** The rows, or `null` while the first query is in flight. */
  rows: readonly ChartQueryRow[] | null;
  /** The first row, for the common single-aggregate case. */
  row: ChartQueryRow | undefined;
  /** What the last query threw, as thrown; `undefined` while it has not failed. */
  error: unknown;
}

export function useChartQuery(options: ChartQueryOptions): ChartQueryResult {
  const { filterBy, deps = [] } = options;
  const { selection } = useMosaic();
  const reading = useReading();
  const relation = options.relation === undefined ? reading : options.relation;
  const { rows, error } = useQueryClient(filterBy === undefined ? selection : filterBy, options.query, deps, relation);
  return { rows, row: rows?.[0], error };
}

/**
 * One Mosaic client for the life of `deps`: its rows, what it threw, and the client itself, which a
 * control publishing a clause names as that clause's `source`. Mosaic's own `makeClient` is the
 * client; this is only its React life-cycle, and `useChartQuery` and `useMosaicInput` share it.
 */
export function useQueryClient(
  filterBy: Selection | null,
  query: (filter: FilterExpr) => Query | null,
  deps: readonly unknown[],
  relation: Relation | null = null,
): { client: MosaicClient | null; rows: readonly ChartQueryRow[] | null; error: unknown } {
  const { engine, onFailure } = useMosaic();
  const enabled = useClientsEnabled();
  // Read the latest builder without making it a dependency: an inline arrow would reconnect the
  // client on every render, and reconnecting re-runs the query.
  const latest = useRef(query);
  latest.current = query;
  // What a new client is born with, read when it is made; the two effects below follow both after.
  const born = useRef({ enabled, relation });
  born.current = { enabled, relation };
  // One identity per change of any of `deps`: a new client per new query shape.
  const inputs = useKeyed(() => ({}), deps);
  const [client, setClient] = useState<MosaicClient | null>(null);
  const [rows, setRows] = useState<readonly ChartQueryRow[] | null>(null);
  const [error, setError] = useState<unknown>(undefined);

  useEffect(() => {
    setRows(null);
    setError(undefined);
    const coordinator = internalCoordinatorOf(engine);
    const instance = makeClient({
      coordinator,
      // Born as `MosaicClients` says now; the effect below follows it after.
      enabled: born.current.enabled,
      selection: filterBy ?? undefined,
      query: (filter) => latest.current(filter ?? []),
      queryResult: (data) => {
        setError(undefined);
        setRows(Array.from(data as Iterable<ChartQueryRow>));
      },
      queryError: (thrown) => {
        const failure = queryFailure(thrown);
        setError(() => failure);
        onFailure(failure);
      },
    });
    // Before its first query, which `initialize` asks after a turn: what the page's resolver crosses
    // every other relation's clauses into.
    (instance as MosaicClient & RelationClient).relation = born.current.relation;
    setClient(instance);
    return () => coordinator.disconnect(instance);
  }, [engine, filterBy, onFailure, inputs]);

  // The relation is read when the client asks, so a new one needs no new client — only a new answer.
  const relationKey = relation?.key ?? null;
  useEffect(() => {
    const at = client as (MosaicClient & RelationClient) | null;
    if (!at || (at.relation?.key ?? null) === relationKey) return;
    at.relation = born.current.relation;
    at.requestQuery();
  }, [client, relationKey]);

  useEffect(() => {
    if (client) client.enabled = enabled;
  }, [client, enabled]);

  return { client, rows, error };
}

