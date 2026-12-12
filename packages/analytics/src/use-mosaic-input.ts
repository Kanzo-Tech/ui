"use client";

import { clauseInterval, clauseMatch, clausePoint, clausePoints, count as sqlCount, desc as sqlDesc, max as sqlMax, min as sqlMin, MosaicClient, onRelation, Query, type FilterExpr, type Relation, type Selection, type SelectionClause, type TableExpr } from "@kanzo-tech/mosaic";
import { useCallback, useEffect, useRef, useState } from "react";
import { claimPlace, heldClause, releasePlace, type ClausePlace } from "./clause-place.js";
import { useQueryClient, type ChartQueryRow as QueryRow } from "./use-chart-query.js";

/**
 * **The Mosaic half of an input**, with no DOM in it: the conversation every control in
 * `chart-inputs.tsx` has with the coordinator, and the three lookups and clauses those controls
 * publish. A control there is chrome over one of these — Ark's parts, the tokens, the warm-up on
 * hover — and nothing in this file knows which part draws it.
 *
 * vgplot's `menu`, `search` and `slider` are the reference: the same lookups (grouped counts,
 * distinct values, an extent) and the same clauses (`clausePoints` or `clausePoint`, `clauseMatch`,
 * `clauseInterval`), each with the client as its `source` so a control never filters itself.
 */

export interface MosaicInputOptions<T> {
  /** Filters the widget's own lookup query. `null` = the full relation. */
  filterBy: Selection | null;
  /** Where the widget publishes. `null` = nowhere. */
  as: Selection | null;
  /** The lookup query, or `null` when there is nothing to ask the coordinator for. */
  build: (filter: FilterExpr) => Query | null;
  /** Rebuilds the client — and re-runs the lookup — when any entry changes. */
  deps: readonly unknown[];
  clause: (source: MosaicClient, value: T | undefined) => SelectionClause;
  /** The representative value of the warm-up clause published on hover/focus. */
  activateValue: T;
  /** Reads the widget's own clause value back out of the selection. Defaults to an identity cast. */
  decode?: (value: unknown) => T;
  /**
   * The relation the widget reads, as the page knows it: what its clause is published on, and what a
   * clause published on another relation reaches its lookup crossed into. `null` names none.
   */
  relation?: Relation | null;
}

export interface MosaicInputState<T> {
  /** Lookup rows, or `null` while the query is in flight (or when there is no query). */
  rows: readonly QueryRow[] | null;
  /** What the lookup threw, as thrown; `undefined` while it has not failed. */
  error: unknown;
  /** The value this widget currently holds in the selection — its observable half. */
  selected: T | undefined;
  publish: (value: T | undefined) => void;
  activate: () => void;
}

/**
 * The conversation with Mosaic that every input in this file has: a lookup query that re-runs under
 * the crossfilter, a clause published with `source` set so a control never filters itself, and a
 * warm-up so the first interaction is not the first query.
 *
 * Exported because the three controls here are surfaces over it, not the only surfaces it allows —
 * a chip row, a segmented switch or a map lasso is the same conversation with different chrome, and
 * without this the alternative is reimplementing it.
 */
export function useMosaicInput<T>(
  options: MosaicInputOptions<T>
): MosaicInputState<T> {
  const { filterBy, as, deps, relation = null } = options;
  const latest = useRef(options);
  latest.current = options;
  const { client, rows, error } = useQueryClient(filterBy, (filter) => latest.current.build(filter), deps, relation);
  /** The page's place for the widget's clause, while it has a client: see `ClausePlace`. */
  const place = useRef<ClausePlace | null>(null);
  /** The widget's clause, on the relation it reads, under its place's source; the client is exempt from it. */
  const clauseOf = useCallback(
    (source: MosaicClient, value: T | undefined) =>
      onRelation({ ...latest.current.clause(source, value), source: place.current?.source ?? source }, latest.current.relation),
    [],
  );
  const [selected, setSelected] = useState<T | undefined>(undefined);
  const decoded = useCallback(
    (raw: unknown) => (raw === undefined ? undefined : (latest.current.decode?.(raw) ?? (raw as T))),
    [],
  );

  useEffect(() => {
    if (!as || !client) return;
    const { meta, fields } = clauseOf(client, undefined);
    const at = (place.current = claimPlace(as, `${JSON.stringify(latest.current.relation)}\0${meta?.type}\0${fields}`));
    const sync = () => setSelected(decoded(as.valueFor(at.source)));
    // A clause the page still holds here is this widget's again, republished so its client is exempt.
    const held = heldClause(at);
    if (held) as.update((at.last = clauseOf(client, decoded(held.value))));
    sync();
    as.addEventListener("value", sync);
    return () => {
      as.removeEventListener("value", sync);
      // The clause is the page's and stays; a remount takes it back.
      releasePlace(at);
      place.current = null;
    };
  }, [as, client, clauseOf, decoded]);

  const publish = useCallback(
    (value: T | undefined) => {
      setSelected(value);
      if (as && client && place.current) as.update((place.current.last = clauseOf(client, value)));
    },
    [as, client, clauseOf],
  );

  const activate = useCallback(() => {
    if (as && client) as.activate(clauseOf(client, latest.current.activateValue));
  }, [as, client, clauseOf]);

  return { rows, error, selected, publish, activate };
}

/** What an input reads its lookup from; `null` when it asks nothing (its values are given). */
export interface InputLookup {
  readonly table: TableExpr;
  readonly column: string;
}

type InputSpec<T> = Pick<MosaicInputOptions<T>, "activateValue" | "build" | "clause" | "decode">;

/**
 * A facet over a column's values, vgplot's `menu`: the `limit` most frequent values with their counts
 * (one past it, to know the tail exists without asking a second question), published as points — or a
 * point, one value at a time.
 */
export function facetInput(
  lookup: InputLookup | null,
  field: string,
  { limit, multiple }: { readonly limit: number; readonly multiple: boolean },
): InputSpec<readonly unknown[]> {
  return {
    activateValue: [0],
    build: (filter) =>
      lookup &&
      Query.from(lookup.table)
        .select({ value: lookup.column, count: sqlCount() })
        .where(filter)
        .groupby(lookup.column)
        .orderby(sqlDesc(sqlCount()), lookup.column)
        .limit(limit + 1),
    clause: (client, value) =>
      multiple
        ? // Nothing ticked is no clause, not an empty one: from mosaic-core 0.30 an empty list is
          // `FALSE`, a filter that drops every row, where 0.29 read it as a retraction.
          clausePoints([field], value?.length ? value.map((entry) => [entry]) : undefined, { source: client })
        : clausePoint(field, value?.[0], { source: client }),
    decode: (value) => (multiple ? (value as unknown[][]).map((tuple) => tuple[0]) : [value]),
  };
}

/** A text match on a column, vgplot's `search`: its first `limit` distinct values to complete from. */
export function searchInput(
  lookup: InputLookup | null,
  field: string,
  { limit, method, caseSensitive }: { readonly limit: number; readonly method: "contains" | "prefix" | "suffix" | "regexp"; readonly caseSensitive: boolean },
): InputSpec<string> {
  return {
    activateValue: "",
    build: (filter) =>
      lookup && Query.from(lookup.table).select({ value: lookup.column }).distinct().where(filter).orderby(lookup.column).limit(limit),
    clause: (client, value) => clauseMatch(field, value ?? null, { source: client, method, caseSensitive }),
  };
}

/** A value or a range, vgplot's `slider`: the column's extent, published as a point or an interval. */
export type SliderInputValue = number | readonly [number, number];

/**
 * A slider's lookup and clause. `pixelSize` is the binning hint of the interval clause, read when the
 * clause is built: the control knows its step only once the extent has answered.
 */
export function sliderInput(
  lookup: InputLookup | null,
  field: string,
  { select, pixelSize }: { readonly select: "point" | "interval"; readonly pixelSize: { readonly current: number } },
): InputSpec<SliderInputValue> {
  return {
    activateValue: select === "interval" ? ([0, 0] as const) : 0,
    build: (filter) => lookup && Query.select({ min: sqlMin(lookup.column), max: sqlMax(lookup.column) }).from(lookup.table).where(filter),
    clause: (client, value) => {
      if (select !== "interval") return clausePoint(field, value, { source: client });
      const domain = value as [number, number] | undefined;
      return clauseInterval(field, domain ?? null, {
        source: client,
        bin: "ceil",
        scale: domain ? { type: "identity", domain } : undefined,
        pixelSize: pixelSize.current,
      });
    },
  };
}
