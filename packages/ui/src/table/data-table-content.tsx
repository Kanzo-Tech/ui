"use client";

import { flexRender } from "@tanstack/react-table";
import type React from "react";
import { cn } from "../lib/cn.js";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "../simples/table.js";
import { Skeleton } from "../simples/skeleton.js";
import { useDataTableContext } from "./data-table-root.js";

export interface DataTableContentProps<TData = unknown>
  extends Omit<React.ComponentProps<typeof Table>, "children"> {
  /** Shown in place of the body when there are no rows. */
  empty?: React.ReactNode;
  /** Row activation. Cells that stop propagation still win. */
  onRowClick?: (row: TData) => void;
  /**
   * The rows are on their way: the header stands and the body is {@link LOADING_ROWS} rows of
   * skeleton cells, one per visible column, so the box does not jump when the rows land.
   */
  loading?: boolean;
  /**
   * Rows just added, which the reader should find: such a row carries `data-fresh` and a wash that
   * fades when the predicate stops answering `true` for it. The host decides how long that is.
   */
  isRowFresh?: (row: TData) => boolean;
  /**
   * No box: the table is the whole body of the region it sits in (a panel, a dock), whose own edges
   * already frame it, so a border and rounded corners inside them would draw a second frame. Its
   * rows keep their lines and the header its own. *What would reverse it:* a flush table read
   * beside other content, where nothing else marks where it ends.
   */
  flush?: boolean;
  /** Applied to the bordered box; the remaining props reach the `<table>`. */
  className?: string;
}

/**
 * `clip` rather than `hidden`, but only when the header pins to the ENCLOSING region: `hidden`
 * makes this box a scroll container, so a sticky `th` would pin to it instead of to whatever
 * scrolls. `clip` still clips the rounded corners without being one, so the stickiness passes
 * through. Given a `maxHeight` the wrapper inside is the scroll container, and this box is back to
 * being nothing but a border.
 */
const boxOverflow = (regionScrolled: boolean) =>
  regionScrolled ? "overflow-clip" : "overflow-hidden";

/** The header's `aria-sort`: only a sorted column says it, as the APG's sortable table does. */
/**
 * How many skeleton rows a loading table shows: enough to read as a table, few enough not to promise
 * a page the data may not fill. What would reverse it: a host whose page size is smaller and whose
 * table visibly shrinks when its rows land.
 */
export const LOADING_ROWS = 5;

const sortOf = (sorted: false | "asc" | "desc") =>
  sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined;

/**
 * ARIA contract for `onRowClick`: a `<tr>` is not an interactive role, so the row is made
 * reachable (`tabIndex=0`) and activatable (Enter/Space) rather than being a mouse-only
 * target. Activation is ignored when the key lands on a control inside the row, which keeps
 * a button or checkbox cell behaving as itself.
 */
export function DataTableContent<TData = unknown>(props: DataTableContentProps<TData>) {
  const {
    empty = "No results.",
    onRowClick,
    loading = false,
    isRowFresh,
    flush = false,
    className,
    stickyHeader = false,
    maxHeight,
    ...rest
  } = props;
  const table = useDataTableContext<TData>();
  const regionScrolled = stickyHeader && maxHeight === undefined;

  const rows = table.getRowModel().rows;
  const defaultSize = table._getDefaultColumnDef().size;
  const colSpan = table.getVisibleLeafColumns().length || 1;
  const hasFooter = table
    .getFooterGroups()
    .some((group) => group.headers.some((header) => header.column.columnDef.footer));

  return (
    <div
      className={cn(boxOverflow(regionScrolled), !flush && "rounded-lg border border-border", className)}
      data-slot="data-table-content"
    >
      <Table
        aria-busy={loading || undefined}
        maxHeight={maxHeight}
        stickyHeader={stickyHeader}
        {...rest}
      >
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => (
                // Only a column that declares its own `size` gets a width. TanStack merges a
                // default of 150 into every column, and applying that would fix the whole table.
                <TableHead
                  aria-sort={sortOf(header.column.getIsSorted())}
                  key={header.id}
                  style={
                    header.column.columnDef.size === defaultSize
                      ? undefined
                      : { width: header.getSize() }
                  }
                >
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>

        <TableBody>
          {loading ? (
            Array.from({ length: LOADING_ROWS }, (_, index) => (
              <TableRow key={index}>
                {table.getVisibleLeafColumns().map((column) => (
                  <TableCell key={column.id}>
                    <Skeleton className="h-4 w-3/4" />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : rows.length ? (
            rows.map((row) => (
              <TableRow
                className={onRowClick ? "cursor-pointer" : undefined}
                data-fresh={isRowFresh?.(row.original) || undefined}
                data-state={row.getIsSelected() ? "selected" : undefined}
                key={row.id}
                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                onKeyDown={
                  onRowClick
                    ? (event) => {
                        if (event.target !== event.currentTarget) return;
                        if (event.key !== "Enter" && event.key !== " ") return;
                        event.preventDefault();
                        onRowClick(row.original);
                      }
                    : undefined
                }
                tabIndex={onRowClick ? 0 : undefined}
              >
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell
                className="h-24 whitespace-normal text-center text-muted-foreground"
                colSpan={colSpan}
              >
                {empty}
              </TableCell>
            </TableRow>
          )}
        </TableBody>

        {/* Only render a <tfoot> when a column actually defines a `footer` — TanStack's
            getFooterGroups() always returns groups, so an unguarded map would emit an empty
            footer row on every table. */}
        {hasFooter && (
          <TableFooter>
            {table.getFooterGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableCell key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.footer, header.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableFooter>
        )}
      </Table>
    </div>
  );
}
