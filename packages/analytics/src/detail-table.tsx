"use client";

import { useMosaic } from "@kanzo-tech/mosaic/react";
import type { Temporal } from "@kanzo-tech/graphar";
import { asc, clauseField, count, desc, onRelation, Query, Selection, sql, type ClauseSource, type ExprNode, type SelectionClause } from "@kanzo-tech/mosaic";
import type { ColumnDef, PaginationState, SortingState } from "@tanstack/react-table";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import { cn, useKeyed, useLocale, Skeleton } from "@kanzo-tech/ui";
import { DataTableContent, DataTablePagination, DataTableRoot, sortableHeader, useDataTable } from "@kanzo-tech/ui/table";
import { ChartFilter } from "./chart-inputs.js";
import { chartTableKey } from "./chart-spec.js";
import { TruncatedText } from "./truncated-text.js";
import type { FieldStat } from "./field-stats.js";
import { useClauses } from "./filter-bar.js";
import { useRelation, type RelationExpr } from "./mosaic-provider.js";
import { useChartQuery, useQueryClient, type ChartQueryRow } from "./use-chart-query.js";
import { searchable, searchClause, searchPredicate, TableSearch, type TableSearchValue } from "./table-search.js";

export interface DetailTableProps extends Omit<React.ComponentProps<typeof DataTableRoot>, "table"> {
  /** The relation the rows are read from, as `ChartRoot` takes it. */
  relation: RelationExpr;
  fields: readonly FieldStat[];
  /** The columns shown, in order. */
  columns: readonly string[];
  /** Rows per page the table starts with; the reader can change it. Default 25. */
  pageSize?: number;
  /** A column's width in CSS pixels, by column; a column not here sizes to its content. */
  widths?: Readonly<Record<string, number>>;
  /**
   * Called with every column's width when the reader lets go of a column's edge, or resets one by
   * double-clicking it. Without it the widths still change, for as long as the table is shown.
   */
  onWidthsChange?: (widths: Readonly<Record<string, number>>) => void;
  /** Called with the table's own filters and order whenever they change, so an export can follow them. */
  onViewChange?: (view: DetailTableView) => void;
}

/** What the table adds to the page's filters: its search and column filters, and its order. */
export interface DetailTableView {
  where: readonly ExprNode[];
  sort: { column: string; desc: boolean } | null;
}

/** The page sizes a reader can pick beside the pager; the table's `pageSize` is where it starts. */
const PAGE_SIZES = [10, 25, 50, 100];

/** The narrowest and widest a reader can drag a column, in CSS pixels, and what an arrow key moves it by. */
const WIDTH = { min: 64, max: 640, step: 16 } as const;
const clampWidth = (width: number) => Math.round(Math.min(WIDTH.max, Math.max(WIDTH.min, width)));

/** How far, in CSS pixels, a press on a column's edge moves before it is a drag rather than a click. */
const DRAG_SLOP = 3;

/** A column's width as inline styles, which hold it whatever its content; none for a column that sizes to it. */
const sizedTo = (width: number | undefined): React.CSSProperties | undefined =>
  width === undefined ? undefined : { width, minWidth: width, maxWidth: width };

/** A clause that takes `source`'s off the selection without calling its `reset`: no predicate, nothing kept. */
function withdrawn(source: object): SelectionClause {
  return { source, fields: [], value: null, predicate: null };
}

/**
 * An answer that outlives the next query: `useChartQuery` gives `null` from the moment its
 * dependencies change until the new answer lands, and this keeps the last one meanwhile, `stale`
 * while it is not the current one. A new `scope` drops it, so another table never shows this one's.
 */
function useLatest<T>(value: T | null | undefined, scope: string): { value: T | null | undefined; stale: boolean } {
  const [kept, setKept] = useState<{ scope: string; value: T } | null>(null);
  if (value != null && (kept === null || kept.value !== value || kept.scope !== scope)) setKept({ scope, value });
  if (value != null) return { value, stale: false };
  const held = kept !== null && kept.scope === scope ? kept.value : undefined;
  return held === undefined ? { value, stale: false } : { value: held, stale: true };
}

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
  const { relation, fields, columns, pageSize: initialPageSize = 25, widths: given, onWidthsChange, onViewChange, className, slot, ...rest } = props;
  // A page where nothing follows a filter (`MosaicProvider`'s `crossfilter`, off under an Ask answer)
  // gets no "Filter the whole dashboard": there is no dashboard there for the search to spread to, as
  // `ChartCard` draws no interactor there.
  const { selection, crossfilter } = useMosaic();
  const { locale } = useLocale();
  const read = useRelation(relation);
  const table = read.table!;
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: initialPageSize });
  const [sorting, setSorting] = useState<SortingState>([]);
  // The widths drawn: the given ones, and the reader's while a column's edge is dragged.
  const [widths, setWidths] = useState<Readonly<Record<string, number>>>(given ?? {});
  const [seenWidths, setSeenWidths] = useState(given);
  if (seenWidths !== given) {
    setSeenWidths(given);
    setWidths(given ?? {});
  }
  // The first width set keeps every other column but the last where it was drawn (`others`), as a
  // spreadsheet does: else the columns that shared the spare width would give it all to the last one,
  // and the column beside the dragged edge would jump to it.
  const resize = (name: string, to: number | undefined, commit: boolean, others?: Readonly<Record<string, number>>) => {
    const next: Record<string, number> = {};
    if (Object.keys(widths).length === 0 && others)
      for (const [other, at] of Object.entries(others)) next[other] = clampWidth(at);
    else Object.assign(next, widths);
    if (to === undefined) delete next[name];
    else next[name] = clampWidth(to);
    setWidths(next);
    if (commit) onWidthsChange?.(next);
  };
  const key = chartTableKey(table);
  const byName = useMemo(() => new Map(fields.map((f) => [f.name, f])), [fields]);
  const shown = columns.filter((name) => byName.has(name));
  const { pageIndex, pageSize } = pagination;
  const sort = sorting[0];
  // The reader's search over one column: a `WHERE` of this table's own, and — while `spread` is on —
  // a clause of the page's selection too, so the rest of the dashboard follows it (see below).
  const [search, setSearch] = useState<TableSearchValue | null>(null);
  const [spread, setSpread] = useState(false);
  // The search clause's source, for this table's life: the bar's chip, or "Clear filters", resets it,
  // and that empties the search. The switch is the reader's alone: it says where the search applies,
  // and only a click on it changes that. `searchEpoch` draws the search row anew, empty.
  const [searchEpoch, setSearchEpoch] = useState(0);
  const [source] = useState(() => ({
    reset: () => {
      setSearch(null);
      setSearchEpoch((epoch) => epoch + 1);
    },
  }));
  // The column filters' clauses, held by the table: its own `WHERE` always, and — while `spread` is on —
  // mirrored into the page's selection, each under a source of the table's, so the rest of the
  // dashboard follows them and the bar draws their chips. Removing a chip unticks its filter.
  const [local] = useState(() => Selection.crossfilter());
  const localClauses = useClauses(local);
  const tickedKey = localClauses.filter((c) => c.predicate != null).map((c) => String(c.predicate)).join("\u0000");
  const ticked = useKeyed(() => localClauses.filter((c) => c.predicate != null), tickedKey);
  const [mirrors] = useState(() => new Map<string, ClauseSource>());
  const mirrorOf = useCallback(
    (column: string): ClauseSource => {
      let mirror = mirrors.get(column);
      if (!mirror) {
        mirror = {
          reset: () => {
            const own = local.clauses.find((c) => clauseField(c) === column);
            if (own) local.reset([own]);
          },
        };
        mirrors.set(column, mirror);
      }
      return mirror;
    },
    [mirrors, local],
  );
  const searched = useMemo(() => searchPredicate(search), [search]);
  const searchKey = searched === null ? "" : JSON.stringify(search);
  const onSearch = (next: TableSearchValue | null) => {
    if ((next === null ? "" : JSON.stringify(next)) === searchKey) return;
    setSearch(next);
    setPagination((current) => ({ ...current, pageIndex: 0 }));
  };

  // A new selection is a new result: page one of it, not page seven of something smaller.
  const clauses = useClauses(selection);
  const [seen, setSeen] = useState(clauses);
  if (seen !== clauses) {
    setSeen(clauses);
    setPagination((current) => ({ ...current, pageIndex: 0 }));
  }
  const [seenTicked, setSeenTicked] = useState(tickedKey);
  if (seenTicked !== tickedKey) {
    setSeenTicked(tickedKey);
    setPagination((current) => ({ ...current, pageIndex: 0 }));
  }
  const own = useMemo(() => ticked.map((c) => c.predicate as ExprNode), [ticked]);

  // How many rows the page's filters leave (`all`) and, of them, how many the search matches (`n`).
  // The client is named in the search's clause as exempt from it: the count reads the rows the search
  // leaves out too, so `all` stays the rows under the page's other filters.
  const total = useQueryClient(
    selection,
    (filter) =>
      Query.from(table)
        .select(searched === null ? { n: count(), all: count() } : { n: sql`count(*) FILTER (WHERE ${searched})`, all: count() })
        .where(filter)
        .where(own),
    [key, searchKey, tickedKey],
    read.relation,
  );
  const { rows } = useChartQuery({
    relation: read.relation,
    deps: [key, shown.join("\u0000"), pageIndex, pageSize, sort?.id, sort?.desc, searchKey, tickedKey],
    query: (filter) => {
      if (shown.length === 0) return null;
      const query = Query.from(table).select(...shown).where(filter).where(own);
      if (searched !== null) query.where(searched);
      if (sort) query.orderby(sort.desc ? desc(sort.id) : asc(sort.id));
      return query.limit(pageSize).offset(pageIndex * pageSize);
    },
  });
  // While the next answer is on its way, the last one stays, dimmed: a new page, sort or search
  // does not flash the skeleton. Another table or other columns start again from the skeleton.
  const scope = `${key ?? ""}\u0000${shown.join("\u0000")}`;
  const counted = useLatest(total.rows?.[0], key ?? "");

  // While `spread` is on, the search is a clause on the table's relation: KPIs, charts and other tables
  // follow it, and the bar draws its chip. The table keeps its own `WHERE` either way, so its rows do
  // not wait on the selection. Published again when the search or the count's client changes; withdrawn
  // (a clause with no predicate replaces it) when the switch goes off, the search empties or the
  // table goes away.
  useEffect(() => {
    const clause = spread ? searchClause(search, { source, clients: total.client ? new Set([total.client]) : undefined }) : null;
    if (clause) selection.update(onRelation(clause, read.relation));
    else if (selection.clauses.some((c) => c.source === source)) selection.update(withdrawn(source));
  }, [spread, search, read.relation, total.client, selection, source]);
  // The ticked column filters, mirrored while `spread` is on, and withdrawn from the page when it goes
  // off or a filter is cleared.
  useEffect(() => {
    const kept = new Set<string>();
    if (spread) {
      for (const clause of ticked) {
        const column = clauseField(clause);
        if (column === null) continue;
        kept.add(column);
        selection.update(onRelation({ ...clause, source: mirrorOf(column) }, read.relation));
      }
    }
    for (const [column, mirror] of mirrors) {
      if (!kept.has(column) && selection.clauses.some((c) => c.source === mirror)) selection.update(withdrawn(mirror));
    }
  }, [spread, ticked, read.relation, selection, mirrors, mirrorOf]);
  useEffect(
    () => () => {
      for (const mine of [source, ...mirrors.values()]) {
        if (selection.clauses.some((c) => c.source === mine)) selection.update(withdrawn(mine));
      }
    },
    [selection, source, mirrors],
  );
  // The table's own filters and order, for an export to follow.
  const sortColumn = sort?.id;
  const sortDesc = sort?.desc ?? false;
  useEffect(() => {
    onViewChange?.({
      where: searched === null ? own : [...own, searched],
      sort: sortColumn === undefined ? null : { column: sortColumn, desc: sortDesc },
    });
  }, [own, searched, sortColumn, sortDesc, onViewChange]);
  const listed = useLatest(rows, scope);
  const n = Number(counted.value?.n ?? 0);
  const all = Number(counted.value?.all ?? 0);
  const searchFields = searchable(fields, shown);

  const named = useKeyed(() => shown, shown.join("\u0000"));
  const columnDefs = useMemo<ColumnDef<ChartQueryRow>[]>(
    () =>
      named.map((name) => {
        const field = byName.get(name);
        const numeric = field?.kind === "numeric";
        // A time is filtered by its range in the bar, not by ticking its instants one by one.
        const filterable = field?.kind !== "temporal";
        const Sort = sortableHeader<ChartQueryRow, unknown>(<span className="truncate">{name}</span>, { align: numeric ? "end" : "start" });
        return {
          id: name,
          accessorFn: (row) => row[name],
          // The widths are read from `ColumnWidths`, not closed over here: a column that changed with
          // every pixel dragged would draw its header again, and its edge would lose the pointer.
          header: (context) => (
            <SizedHeader name={name}>
              <div className="flex min-w-0 items-center gap-0.5">
                <div className="min-w-0 flex-1 overflow-hidden">
                  <Sort {...context} />
                </div>
                {filterable ? (
                  // The column's values with their counts, ticked as in a spreadsheet. It publishes into
                  // the table's own selection (`local`, above), which filters the table, and the whole
                  // dashboard while `spread` is on. Shown on hover or focus, as the sort arrow is, and
                  // while it is open or has values ticked (its count badge).
                  <ChartFilter
                    as={local}
                    className="shrink-0"
                    column={name}
                    controlClassName={cn(
                      "relative border-transparent bg-transparent px-1.5 text-muted-foreground shadow-none hover:text-foreground dark:bg-transparent",
                      "opacity-0 transition-opacity group-hover/head:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 has-[[data-slot=badge]]:opacity-100 motion-reduce:transition-none",
                    )}
                    label={<span className="sr-only">{`Filter ${name}`}</span>}
                    limit={200}
                    relation={relation}
                    searchable
                    size="sm"
                  />
                ) : null}
              </div>
            </SizedHeader>
          ),
          cell: ({ getValue }) => (
            <SizedCell name={name} numeric={numeric}>
              <Cell field={field} value={getValue()} />
            </SizedCell>
          ),
        };
      }),
    [named, byName, local, relation],
  );

  const page = useMemo(() => (listed.value ? [...listed.value] : EMPTY), [listed.value]);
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
    <ColumnWidths value={{ widths, resize }}>
    <DataTableRoot
      // A table stretched to its box shares the spare width out among its columns, so a column given a
      // narrower width than its share would not get narrower. While any column has a width, the last
      // column takes what is left over, as a spreadsheet's empty columns do, and the rest keep theirs.
      className={cn(className, Object.keys(widths).length > 0 && "[&_th:last-child]:w-full")}
      table={data}
      {...rest}
      slot={slot ?? "detail-table"}
    >
      {searchFields.length > 0 ? (
        <TableSearch
          key={searchEpoch}
          fields={searchFields}
          matching={counted.value ? n : undefined}
          onChange={onSearch}
          onSpreadChange={crossfilter ? setSpread : undefined}
          spread={spread}
          total={counted.value ? all : undefined}
        />
      ) : null}
      <DataTableContent
        aria-busy={listed.stale || undefined}
        className={cn("transition-opacity motion-reduce:transition-none", listed.stale && "opacity-60")}
        empty={listed.value == null ? <Skeleton className="h-40 w-full" /> : "No rows in the current selection."}
        maxHeight="28rem"
        stickyHeader
      />
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-muted-foreground text-xs tabular-nums">
          {n === 0
            ? "0 rows"
            : `${(pageIndex * pageSize + 1).toLocaleString(locale)}–${Math.min(n, (pageIndex + 1) * pageSize).toLocaleString(locale)} of ${n.toLocaleString(locale)}`}
        </span>
        <DataTablePagination className="ms-auto" pageSizes={PAGE_SIZES} />
      </div>
    </DataTableRoot>
    </ColumnWidths>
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

/** The columns' widths and how to change one, to the headers and cells of a `DetailTable`. */
const ColumnWidths = createContext<{
  widths: Readonly<Record<string, number>>;
  resize: (name: string, width: number | undefined, commit: boolean, others?: Readonly<Record<string, number>>) => void;
}>({ widths: {}, resize: () => {} });

/** A header's sort button and, beside it rather than in it, the edge that resizes the column. */
function SizedHeader({ name, children }: { name: string; children: React.ReactNode }) {
  const { widths, resize } = use(ColumnWidths);
  const width = widths[name];
  return (
    <div className="group/head relative flex min-w-0 items-center" data-column={name} style={sizedTo(width)}>
      <div className="min-w-0 flex-1">{children}</div>
      <ColumnEdge
        column={name}
        onReset={() => resize(name, undefined, true)}
        onResize={(to, commit, others) => resize(name, to, commit, others)}
        width={width}
      />
    </div>
  );
}

/** A body cell at its column's width, cut where it ends and shown whole on hover and focus. */
function SizedCell({ name, numeric, children }: { name: string; numeric: boolean; children: React.ReactNode }) {
  const { widths } = use(ColumnWidths);
  return (
    <TruncatedText className={cn("max-w-64", numeric && "text-end tabular-nums")} style={sizedTo(widths[name])}>
      {children}
    </TruncatedText>
  );
}

/**
 * A column header's end edge, dragged to set the column's width, which is kept when the pointer lets
 * go; double-clicked, the column sizes to its content again. A separator, so the keyboard reaches it:
 * the arrow keys move it a step at a time. It is beside the sort button, not in it, so letting go
 * never sorts. It sits over the header cell's own end padding, where the column ends.
 */
function ColumnEdge({
  column,
  width,
  onResize,
  onReset,
}: {
  column: string;
  width: number | undefined;
  onResize: (width: number, commit: boolean, others?: Readonly<Record<string, number>>) => void;
  onReset: () => void;
}) {
  // The drag under way: where it started, whether the pointer has moved yet, and the last width it
  // set, which is what a lost release keeps. A press that never moves sets no width: a click, or
  // the two of a double-click, leave the column as it was.
  const drag = useRef<{
    x: number;
    start: number;
    direction: number;
    moved: boolean;
    last: number;
    others: Readonly<Record<string, number>>;
  } | null>(null);
  // A header cell's content width: the cell, less its padding.
  const cellWidth = (th: HTMLElement) => {
    const style = getComputedStyle(th);
    return th.getBoundingClientRect().width - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd);
  };
  // The column's content width.
  const contentWidth = (edge: HTMLElement) => {
    const th = edge.closest("th");
    return th ? cellWidth(th) : (width ?? WIDTH.min);
  };
  // Every other column's width as drawn, the last one left out, so it takes what is left over.
  const othersOf = (edge: HTMLElement) => {
    const heads = [...(edge.closest("tr")?.querySelectorAll<HTMLElement>("[data-column]") ?? [])].slice(0, -1);
    const others: Record<string, number> = {};
    for (const head of heads) {
      const th = head.closest("th");
      const name = head.dataset.column;
      if (th && name && name !== column) others[name] = cellWidth(th);
    }
    return others;
  };
  // Toward the end of the line widens, which is leftward in a right-to-left page.
  const direction = (edge: HTMLElement) => (getComputedStyle(edge).direction === "rtl" ? -1 : 1);
  return (
    <span
      aria-label={`Resize ${column}`}
      aria-orientation="vertical"
      aria-valuemax={WIDTH.max}
      aria-valuemin={WIDTH.min}
      aria-valuenow={width}
      className="absolute -inset-y-2 -end-2 z-10 w-1.5 cursor-col-resize touch-none select-none hover:bg-border focus-visible:bg-ring focus-visible:outline-none"
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (by === 0) return;
        event.preventDefault();
        const edge = event.currentTarget;
        onResize((width ?? contentWidth(edge)) + by * direction(edge) * WIDTH.step, true, othersOf(edge));
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const edge = event.currentTarget;
        edge.setPointerCapture(event.pointerId);
        const start = contentWidth(edge);
        drag.current = {
          x: event.clientX,
          start,
          direction: direction(edge),
          moved: false,
          last: start,
          others: othersOf(edge),
        };
      }}
      onPointerMove={(event) => {
        const at = drag.current;
        if (!at) return;
        // No button held: the release never reached the edge, so the drag ended where it last was,
        // and the pointer passing over the edge now resizes nothing.
        if ((event.buttons & 1) === 0) {
          drag.current = null;
          if (at.moved) onResize(at.last, true);
          return;
        }
        const by = event.clientX - at.x;
        if (!at.moved && Math.abs(by) < DRAG_SLOP) return;
        at.moved = true;
        at.last = at.start + by * at.direction;
        onResize(at.last, false, at.others);
      }}
      onPointerUp={(event) => {
        const at = drag.current;
        if (!at) return;
        drag.current = null;
        if (at.moved) onResize(at.start + (event.clientX - at.x) * at.direction, true);
      }}
      // The edge lost the pointer before it was let go of (the window lost it, say): the drag ends
      // where it last was.
      onLostPointerCapture={() => {
        const at = drag.current;
        if (!at) return;
        drag.current = null;
        if (at.moved) onResize(at.last, true);
      }}
      role="separator"
      tabIndex={0}
    />
  );
}

function Cell({ field, value }: { field: FieldStat | undefined; value: unknown }) {
  const { locale } = useLocale();
  if (value == null) return <span className="text-muted-foreground">—</span>;
  if (field?.kind === "numeric") return <>{Number(value).toLocaleString(locale, { maximumFractionDigits: 2 })}</>;
  if (field?.kind === "temporal") return <>{formatTemporal(field.dataType, value, locale)}</>;
  return <>{String(value)}</>;
}
