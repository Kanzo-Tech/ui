"use client";

import { asc, clauseField, count, desc, Query, Selection, sql, type ClauseSource, type ExprNode, type SelectionClause } from "@kanzo-tech/mosaic";
import { onRelation, type RelationExpr } from "@kanzo-tech/relations";
import { useEffect, useRef, useState } from "react";
import type React from "react";
import { ark } from "@ark-ui/react/factory";
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, ChevronsUpDownIcon } from "lucide-react";
import { cn } from "../lib/cn.js";
import { Button } from "../simples/button.js";
import { useLocale } from "../simples/locale.js";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../simples/menu.js";
import { Pagination, PaginationNextTrigger, PaginationPrevTrigger } from "../simples/pagination.js";
import { Skeleton } from "../simples/skeleton.js";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../simples/table.js";
import { chartTableKey } from "./chart-spec.js";
import type { FieldStat } from "./field-stats.js";
import { useClauses } from "./filter-bar.js";
import { useMosaic, useRelation } from "./mosaic-provider.js";
import { ChartFilter } from "./chart-inputs.js";
import { useChartQuery, useQueryClient } from "./use-chart-query.js";
import { searchable, searchClause, searchPredicate, TableSearch, type TableSearchValue } from "./table-search.js";
import { useOverflowing } from "../lib/use-overflowing.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "../simples/tooltip.js";

export interface DetailTableProps extends React.ComponentProps<typeof ark.div> {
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

/** The page sizes a reader can pick; the table's `pageSize` is where it starts. A menu, not a `Select`: a read-only dashboard loads no editor part. */
const PAGE_SIZES = [10, 25, 50, 100] as const;

/** The narrowest and widest a reader can drag a column, in CSS pixels, and what an arrow key moves it by. */
const WIDTH = { min: 64, max: 640, step: 16 } as const;

type Sort = { column: string; desc: boolean } | null;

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
 * counted by DuckDB, so a relation of any size costs one page of DOM. The table is the root
 * barrel's, not `/table`'s — TanStack's row models sort and page in the browser, and here the
 * browser never holds more than the page.
 */
export function DetailTable(props: DetailTableProps) {
  const { relation, fields, columns, pageSize: initialPageSize = 25, widths: given, onWidthsChange, onViewChange, className, slot, ...rest } = props;  
  const { selection } = useMosaic();
  const { locale } = useLocale();
  const read = useRelation(relation);
  const table = read.table!;
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [sort, setSort] = useState<Sort>(null);
  // The widths drawn: the given ones, and the reader's while a column's edge is dragged.
  const [widths, setWidths] = useState<Readonly<Record<string, number>>>(given ?? {});
  const [seenWidths, setSeenWidths] = useState(given);
  if (seenWidths !== given) {
    setSeenWidths(given);
    setWidths(given ?? {});
  }
  const resize = (column: string, width: number | undefined, commit: boolean) => {
    const next = { ...widths };
    if (width === undefined) delete next[column];
    else next[column] = Math.round(Math.min(WIDTH.max, Math.max(WIDTH.min, width)));
    setWidths(next);
    if (commit) onWidthsChange?.(next);
  };
  const sized = (column: string) => {
    const width = widths[column];
    return width === undefined ? undefined : { width, minWidth: width, maxWidth: width };
  };
  const key = chartTableKey(table);
  const shown = columns.filter((name) => fields.some((f) => f.name === name));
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
  const ticked = useClauses(local).filter((c) => c.predicate != null);
  const tickedKey = ticked.map((c) => String(c.predicate)).join("\u0000");
  const [mirrors] = useState(() => new Map<string, ClauseSource>());
  const mirrorOf = (column: string): ClauseSource => {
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
  };
  const searched = searchPredicate(search);
  const searchKey = searched === null ? "" : JSON.stringify(search);
  const onSearch = (next: TableSearchValue | null) => {
    if ((next === null ? "" : JSON.stringify(next)) === searchKey) return;
    setSearch(next);
    setPage(0);
  };

  // A new selection is a new result: page one of it, not page seven of something smaller.
  const clauses = useClauses(selection);
  const [seen, setSeen] = useState(clauses);
  if (seen !== clauses) {
    setSeen(clauses);
    setPage(0);
  }
  const [seenTicked, setSeenTicked] = useState(tickedKey);
  if (seenTicked !== tickedKey) {
    setSeenTicked(tickedKey);
    setPage(0);
  }
  const own = ticked.map((c) => c.predicate as ExprNode);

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
    deps: [key, shown.join("\u0000"), page, pageSize, sort?.column, sort?.desc, searchKey, tickedKey],
    query: (filter) => {
      if (shown.length === 0) return null;
      const query = Query.from(table).select(...shown).where(filter).where(own);
      if (searched !== null) query.where(searched);
      if (sort) query.orderby(sort.desc ? desc(sort.column) : asc(sort.column));
      return query.limit(pageSize).offset(page * pageSize);
    },
  });
  // While the next answer is on its way, the last one stays, dimmed: a new page, sort or search
  // does not flash the skeleton. Another table or other columns start again from the skeleton.
  const scope = `${key ?? ""}\u0000${shown.join("\u0000")}`;
  const counted = useLatest(total.rows?.[0], key ?? "");

  // While `spread` is on, the search is a clause on the table's relation: KPIs, charts and other tables
  // follow it, and the bar draws its chip. The table keeps its own `WHERE` either way, so its rows do
  // not wait on the selection. Republished when the search or the count's client changes; withdrawn
  // (a clause with no predicate replaces it) when the switch goes off, the search empties or the
  // table goes away.
  const relationKey = JSON.stringify(read.relation);
  useEffect(() => {
    const clause = spread ? searchClause(search, { source, clients: total.client ? new Set([total.client]) : undefined }) : null;
    if (clause) selection.update(onRelation(clause, read.relation));
    else if (selection.clauses.some((c) => c.source === source)) selection.update(withdrawn(source));
    // `searchKey` and `relationKey` stand in for `search` and `read.relation`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spread, searchKey, relationKey, total.client, selection, source]);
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
    // `tickedKey` and `relationKey` stand in for `ticked` and `read.relation`; `mirrorOf` reads only refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spread, tickedKey, relationKey, selection]);
  useEffect(
    () => () => {
      for (const mine of [source, ...mirrors.values()]) {
        if (selection.clauses.some((c) => c.source === mine)) selection.update(withdrawn(mine));
      }
    },
    [selection, source, mirrors],
  );
  // The table's own filters and order, for an export to follow.
  useEffect(() => {
    onViewChange?.({ where: searched === null ? own : [...own, searched], sort });
    // `searchKey` and `tickedKey` stand in for `searched` and `own`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey, tickedKey, sort?.column, sort?.desc, onViewChange]);
  const listed = useLatest(rows, scope);
  const n = Number(counted.value?.n ?? 0);
  const all = Number(counted.value?.all ?? 0);
  const searchFields = searchable(fields, shown);
  const byName = new Map(fields.map((f) => [f.name, f]));

  const cycle = (column: string) =>
    setSort((current) =>
      current?.column !== column ? { column, desc: false } : current.desc ? null : { column, desc: true },
    );

  return (
    <ark.div className={cn("flex flex-col gap-3", className)} {...rest} data-slot={slot ?? "detail-table"}>
      {searchFields.length > 0 ? (
        <TableSearch
          key={searchEpoch}
          fields={searchFields}
          matching={counted.value ? n : undefined}
          onChange={onSearch}
          onSpreadChange={setSpread}
          spread={spread}
          total={counted.value ? all : undefined}
        />
      ) : null}
      <Table stickyHeader maxHeight="28rem">
        <TableHeader>
          <TableRow>
            {shown.map((column) => {
              const numeric = byName.get(column)?.kind === "numeric";
              // A time is filtered by its range in the bar, not by ticking its instants one by one.
              const filterable = byName.get(column)?.kind !== "temporal";
              const Icon = sort?.column !== column ? ChevronsUpDownIcon : sort.desc ? ArrowDownIcon : ArrowUpIcon;
              return (
                <TableHead
                  aria-sort={sort?.column === column ? (sort.desc ? "descending" : "ascending") : undefined}
                  className={cn("group/head relative", numeric && "text-end", widths[column] !== undefined && "overflow-hidden")}
                  key={column}
                  style={sized(column)}
                >
                  <div className={cn("-mx-2 flex min-w-0 items-center gap-0.5", numeric && "justify-end")}>
                    <Button
                      className={cn("group/sort min-w-0 max-w-full gap-1", numeric && "flex-row-reverse")}
                      onClick={() => cycle(column)}
                      size="sm"
                      variant="ghost"
                    >
                      <span className="truncate">{column}</span>
                      <Icon
                        className={cn(
                          "size-3.5",
                          sort?.column !== column &&
                            "text-muted-foreground opacity-0 transition-opacity group-hover/sort:opacity-100 group-focus-visible/sort:opacity-100",
                        )}
                      />
                    </Button>
                    {filterable ? (
                      // The column's values with their counts, ticked as in a spreadsheet. It publishes into
                      // the table's own selection (`local`, above), which filters the table, and the whole
                      // dashboard while `spread` is on. Shown on hover or focus, as the sort arrow is, and
                      // while it is open or has values ticked (its count badge).
                      <ChartFilter
                        as={local}
                        className="shrink-0"
                        column={column}
                        controlClassName={cn(
                          "relative border-transparent bg-transparent px-1.5 text-muted-foreground shadow-none hover:text-foreground dark:bg-transparent",
                          "opacity-0 transition-opacity group-hover/head:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 has-[[data-slot=badge]]:opacity-100 motion-reduce:transition-none",
                        )}
                        label={<span className="sr-only">{`Filter ${column}`}</span>}
                        limit={200}
                        relation={relation}
                        searchable
                        size="sm"
                      />
                    ) : null}
                  </div>
                  <ColumnEdge
                    column={column}
                    onReset={() => resize(column, undefined, true)}
                    onResize={(width, commit) => resize(column, width, commit)}
                    width={widths[column]}
                  />
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody
          aria-busy={listed.stale || undefined}
          className={cn("transition-opacity motion-reduce:transition-none", listed.stale && "opacity-60")}
        >
          {listed.value == null ? (
            <TableRow>
              <TableCell colSpan={Math.max(1, shown.length)}>
                <Skeleton className="h-40 w-full" />
              </TableCell>
            </TableRow>
          ) : listed.value.length === 0 ? (
            <TableRow>
              <TableCell className="h-24 text-center text-muted-foreground" colSpan={Math.max(1, shown.length)}>
                No rows in the current selection.
              </TableCell>
            </TableRow>
          ) : (
            listed.value.map((row, i) => (
              <TableRow key={page * pageSize + i}>
                {shown.map((column) => (
                  <CutCell
                    className={cn(byName.get(column)?.kind === "numeric" && "text-end tabular-nums")}
                    key={column}
                    style={sized(column)}
                    text={String(row[column] ?? "")}
                  >
                    <Cell field={byName.get(column)} value={row[column]} />
                  </CutCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-muted-foreground text-xs tabular-nums">
          {n === 0
            ? "0 rows"
            : `${(page * pageSize + 1).toLocaleString(locale)}–${Math.min(n, (page + 1) * pageSize).toLocaleString(locale)} of ${n.toLocaleString(locale)}`}
        </span>
        <Menu>
          <MenuTrigger asChild>
            <Button aria-label="Rows per page" className="gap-1 tabular-nums" size="sm" variant="ghost">
              {`${pageSize} per page`}
              <ChevronDownIcon className="size-3.5 text-muted-foreground" />
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuRadioGroup
              onValueChange={({ value }) => {
                setPageSize(Number(value));
                setPage(0);
              }}
              value={String(pageSize)}
            >
              {PAGE_SIZES.map((size) => (
                <MenuRadioItem key={size} value={String(size)}>
                  {size}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
        {n > pageSize ? (
          <Pagination
            className="ms-auto w-auto"
            count={n}
            onPageChange={(details) => setPage(details.page - 1)}
            page={page + 1}
            pageSize={pageSize}
          >
            <PaginationPrevTrigger />
            <PaginationNextTrigger />
          </Pagination>
        ) : null}
      </div>
    </ark.div>
  );
}

/**
 * A time as its column's type says: a `DATE` is a day, a `TIME` a time of day, a `TIMESTAMP` a wall
 * clock reading and a `TIMESTAMPTZ` an instant. Arrow carries the first and third as milliseconds
 * from the epoch in UTC with no zone, so they are read in UTC — a `DATE` read in the viewer's zone
 * is the day before for everyone west of Greenwich. Only an instant is shown in the viewer's zone.
 */
export function formatTemporal(type: string, value: unknown, locale?: string): string {
  const upper = type.toUpperCase();
  if (upper.startsWith("TIME") && !upper.startsWith("TIMESTAMP")) return String(value);
  const date = value instanceof Date ? value : new Date(typeof value === "bigint" ? Number(value) : (value as number));
  if (Number.isNaN(date.getTime())) return String(value);
  if (upper === "DATE") return date.toLocaleDateString(locale, { timeZone: "UTC" });
  const instant = upper === "TIMESTAMPTZ" || upper.includes("WITH TIME ZONE");
  return date.toLocaleString(locale, instant ? undefined : { timeZone: "UTC" });
}

/**
 * A body cell, ellipsised where its 16rem end, and shown whole in a tooltip once it is cut, on pointer
 * and on keyboard focus. The cell itself is measured, again only when its text changes, so the table
 * lays its columns out as it would without one; only a cell that is cut carries a tooltip and takes
 * focus, so a page of cells that fit is the plain cells it was.
 */
function CutCell({
  className,
  style,
  text,
  children,
}: {
  className?: string;
  style?: React.CSSProperties;
  text: string;
  children: React.ReactNode;
}) {
  const cell = useRef<HTMLTableCellElement>(null);
  // A cell that becomes cut is drawn again inside the tooltip's trigger, a new element: `cut` is part
  // of what is measured so the new one is observed, and not the one it replaced.
  const [cut, setCut] = useState(false);
  const overflowing = useOverflowing(cell, `${cut}\u0000${text}`);
  if (overflowing !== cut) setCut(overflowing);
  const td = (
    <TableCell className={cn("max-w-64 truncate", className)} ref={cell} style={style} tabIndex={cut ? 0 : undefined}>
      {children}
    </TableCell>
  );
  if (!cut) return td;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{td}</TooltipTrigger>
      <TooltipContent className="max-w-sm break-words">{children}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A column header's end edge, dragged to set the column's width, which is kept when the pointer lets
 * go; double-clicked, the column sizes to its content again. A separator, so the keyboard reaches it:
 * the arrow keys move it a step at a time. It is beside the sort button, not in it, so letting go
 * never sorts.
 */
function ColumnEdge({
  column,
  width,
  onResize,
  onReset,
}: {
  column: string;
  width: number | undefined;
  onResize: (width: number, commit: boolean) => void;
  onReset: () => void;
}) {
  const drag = useRef<{ x: number; start: number; direction: number } | null>(null);
  const header = (edge: HTMLElement) => edge.parentElement!;
  // Toward the end of the line widens, which is leftward in a right-to-left page.
  const direction = (edge: HTMLElement) => (getComputedStyle(header(edge)).direction === "rtl" ? -1 : 1);
  return (
    <span
      aria-label={`Resize ${column}`}
      aria-orientation="vertical"
      aria-valuemax={WIDTH.max}
      aria-valuemin={WIDTH.min}
      aria-valuenow={width}
      className="absolute inset-y-0 end-0 z-10 w-1.5 cursor-col-resize touch-none select-none hover:bg-border focus-visible:bg-ring focus-visible:outline-none"
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (by === 0) return;
        event.preventDefault();
        const edge = event.currentTarget;
        onResize((width ?? header(edge).getBoundingClientRect().width) + by * direction(edge) * WIDTH.step, true);
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const edge = event.currentTarget;
        edge.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, start: header(edge).getBoundingClientRect().width, direction: direction(edge) };
      }}
      onPointerMove={(event) => {
        const at = drag.current;
        if (at) onResize(at.start + (event.clientX - at.x) * at.direction, false);
      }}
      onPointerUp={(event) => {
        const at = drag.current;
        if (!at) return;
        drag.current = null;
        onResize(at.start + (event.clientX - at.x) * at.direction, true);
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
  if (field?.kind === "temporal") return <>{formatTemporal(field.type, value, locale)}</>;
  return <>{String(value)}</>;
}
