"use client";

import type { Temporal } from "@kanzo-tech/graphar";
import { asc, count, desc, Query } from "@kanzo-tech/mosaic";
import type { ColumnDef, PaginationState, SortingState } from "@tanstack/react-table";
import { useMemo, useState } from "react";
import type React from "react";
import { cn, useKeyed, useLocale, Skeleton } from "@kanzo-tech/ui";
import { DataTableContent, DataTablePagination, DataTableRoot, sortableHeader, useDataTable } from "@kanzo-tech/ui/table";
import { chartTableKey } from "./chart-spec.js";
import { TruncatedText } from "./truncated-text.js";
import type { FieldStat } from "./field-stats.js";
import { useClauses } from "./filter-bar.js";
import { useMosaic, useRelation, type RelationExpr } from "./mosaic-provider.js";
import { useChartQuery, type ChartQueryRow } from "./use-chart-query.js";

export interface DetailTableProps extends Omit<React.ComponentProps<typeof DataTableRoot>, "table"> {
  /** The relation the rows are read from, as `ChartRoot` takes it. */
  relation: RelationExpr;
  fields: readonly FieldStat[];
  /** The columns shown, in order. */
  columns: readonly string[];
  /** Rows per page the table starts with; the reader can change it. Default 25. */
  pageSize?: number;
}

/** The page sizes a reader can pick beside the pager; the table's `pageSize` is where it starts. */
const PAGE_SIZES = [10, 25, 50, 100];

/**
 * The rows behind the charts, re-queried against the crossfilter: one page at a time, sorted and
 * counted by DuckDB, so a relation of any size costs one page of DOM.
 *
 * **It is a `DataTable` in TanStack's server-side mode**, not a second table: `manualSorting` and
 * `manualPagination` hand the sort and the page to the caller, and the caller is DuckDB — the sort
 * is an `ORDER BY`, the page a `LIMIT`/`OFFSET`, the row count a `count(*)`, all under the page's
 * selection. TanStack's row models step aside, so the browser never holds more than the page, and
 * the parts, the sort header and the pager are the ones every other table draws with.
 */
export function DetailTable(props: DetailTableProps) {
  const { relation, fields, columns, pageSize: initialPageSize = 25, className, slot, ...rest } = props;
  const { selection } = useMosaic();
  const { locale } = useLocale();
  const read = useRelation(relation);
  const table = read.table!;
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: initialPageSize });
  const [sorting, setSorting] = useState<SortingState>([]);
  const key = chartTableKey(table);
  const byName = useMemo(() => new Map(fields.map((f) => [f.name, f])), [fields]);
  const shown = columns.filter((name) => byName.has(name));
  const { pageIndex, pageSize } = pagination;
  const sort = sorting[0];

  // A new selection is a new result: page one of it, not page seven of something smaller.
  const clauses = useClauses(selection);
  const [seen, setSeen] = useState(clauses);
  if (seen !== clauses) {
    setSeen(clauses);
    setPagination((current) => ({ ...current, pageIndex: 0 }));
  }

  const total = useChartQuery({ deps: [key], relation: read.relation, query: (filter) => Query.from(table).select({ n: count() }).where(filter) });
  const { rows } = useChartQuery({
    relation: read.relation,
    deps: [key, shown.join("\u0000"), pageIndex, pageSize, sort?.id, sort?.desc],
    query: (filter) => {
      if (shown.length === 0) return null;
      const query = Query.from(table).select(...shown).where(filter);
      if (sort) query.orderby(sort.desc ? desc(sort.id) : asc(sort.id));
      return query.limit(pageSize).offset(pageIndex * pageSize);
    },
  });
  const n = Number(total.row?.n ?? 0);

  const named = useKeyed(() => shown, shown.join("\u0000"));
  const columnDefs = useMemo<ColumnDef<ChartQueryRow>[]>(
    () =>
      named.map((name) => {
        const field = byName.get(name);
        const numeric = field?.kind === "numeric";
        return {
          id: name,
          accessorFn: (row) => row[name],
          header: sortableHeader(name, { align: numeric ? "end" : "start" }),
          cell: ({ getValue }) => (
            <TruncatedText className={cn("max-w-64", numeric && "text-end tabular-nums")}>
              <Cell field={field} value={getValue()} />
            </TruncatedText>
          ),
        };
      }),
    [named, byName],
  );

  const page = useMemo(() => (rows ? [...rows] : EMPTY), [rows]);
  const data = useDataTable<ChartQueryRow>({
    columns: columnDefs,
    data: page,
    manualPagination: true,
    manualSorting: true,
    rowCount: n,
    state: { pagination, sorting },
    // A new page size starts again from the first page, as a new sort does.
    onPaginationChange: (updater) =>
      setPagination((current) => {
        const next = typeof updater === "function" ? updater(current) : updater;
        return next.pageSize === current.pageSize ? next : { ...next, pageIndex: 0 };
      }),
    onSortingChange: (updater) => {
      setSorting(updater);
      setPagination((current) => ({ ...current, pageIndex: 0 }));
    },
  });

  return (
    <DataTableRoot className={className} table={data} {...rest} slot={slot ?? "detail-table"}>
      <DataTableContent empty={rows === null ? <Skeleton className="h-40 w-full" /> : "No rows in the current selection."} maxHeight="28rem" stickyHeader />
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-muted-foreground text-xs tabular-nums">
          {n === 0
            ? "0 rows"
            : `${(pageIndex * pageSize + 1).toLocaleString(locale)}–${Math.min(n, (pageIndex + 1) * pageSize).toLocaleString(locale)} of ${n.toLocaleString(locale)}`}
        </span>
        <DataTablePagination className="ms-auto" pageSizes={PAGE_SIZES} />
      </div>
    </DataTableRoot>
  );
}

const EMPTY: ChartQueryRow[] = [];

/**
 * A time as its data type says, each at its grain: a `year` is its number, a `time` a time of day,
 * a `date` a day and a `timestamp` an instant. Arrow carries a day as milliseconds from the epoch
 * in UTC, so it is read in UTC: a day read in the viewer's zone is the day before for everyone west
 * of Greenwich. An instant is shown in the viewer's zone.
 */
export function formatTemporal(dataType: Temporal, value: unknown, locale?: string): string {
  switch (dataType) {
    case "year":
    case "time":
      return String(value);
    case "date":
    case "timestamp": {
      const date = value instanceof Date ? value : new Date(typeof value === "bigint" ? Number(value) : (value as number));
      if (Number.isNaN(date.getTime())) return String(value);
      return dataType === "date" ? date.toLocaleDateString(locale, { timeZone: "UTC" }) : date.toLocaleString(locale);
    }
  }
}

function Cell({ field, value }: { field: FieldStat | undefined; value: unknown }) {
  const { locale } = useLocale();
  if (value == null) return <span className="text-muted-foreground">—</span>;
  if (field?.kind === "numeric") return <>{Number(value).toLocaleString(locale, { maximumFractionDigits: 2 })}</>;
  if (field?.kind === "temporal") return <>{formatTemporal(field.dataType, value, locale)}</>;
  return <>{String(value)}</>;
}
