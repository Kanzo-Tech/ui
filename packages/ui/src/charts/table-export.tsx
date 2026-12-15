"use client";

import { asc, desc, Query } from "@kanzo-tech/mosaic";
import type { RelationExpr, RelationRef } from "@kanzo-tech/relations";
import { DownloadIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toCsv } from "../lib/csv.js";
import { Button } from "../simples/button.js";
import { Spinner } from "../simples/spinner.js";
import { chartTableKey } from "./chart-spec.js";
import type { DetailTableView } from "./detail-table.js";
import type { FieldStat } from "./field-stats.js";
import { useRelation } from "./mosaic-provider.js";
import { useChartQuery } from "./use-chart-query.js";

export interface TableExportProps {
  /** What the table reads, as `DetailTable` takes it. */
  relation: RelationExpr;
  /** The relation the page knows it by, so the export follows the same filters as the table. */
  reading: RelationRef | null;
  columns: readonly string[];
  fields: readonly FieldStat[];
  /** The table's title, which names the file. */
  title: string;
  /** The table's own search, column filters and order, so the file holds the rows the table shows. */
  view?: DetailTableView;
}

/**
 * Downloads a table's rows as CSV: every row the table shows across all its pages, under the page's
 * filters and the table's own search and column filters, in its columns and its order. The rows are
 * asked for when it is pressed, and not before.
 */
export function TableExport(props: TableExportProps) {
  const [asked, setAsked] = useState(false);
  const shown = props.columns.filter((name) => props.fields.some((f) => f.name === name));
  if (shown.length === 0) return null;
  return (
    <>
      <Button
        aria-label={`Export ${props.title} as CSV`}
        className="text-muted-foreground hover:text-foreground focus-visible:text-foreground"
        disabled={asked}
        onClick={() => setAsked(true)}
        size="icon-sm"
        variant="ghost"
      >
        {asked ? <Spinner /> : <DownloadIcon />}
      </Button>
      {asked ? <Download {...props} columns={shown} onDone={() => setAsked(false)} /> : null}
    </>
  );
}

/** The one query an export asks, as a client of the page's selection; it saves the file and is gone. */
function Download({ relation, reading, columns, fields, title, view, onDone }: TableExportProps & { onDone: () => void }) {
  const table = useRelation(relation).table!;
  const { rows, error } = useChartQuery({
    relation: reading,
    deps: [chartTableKey(table), columns.join("\u0000")],
    query: (filter) => {
      const query = Query.from(table).select(...columns).where(filter);
      if (view && view.where.length > 0) query.where([...view.where]);
      if (view?.sort) query.orderby(view.sort.desc ? desc(view.sort.column) : asc(view.sort.column));
      return query;
    },
  });

  useEffect(() => {
    // A failure has reached the page's `onFailure` already, through the client.
    if (error !== undefined) {
      onDone();
      return;
    }
    if (rows === null) return;
    const kinds = new Map(fields.map((f) => [f.name, f]));
    save(`${fileName(title)}.csv`, toCsv(columns, rows.map((row) => written(row, columns, kinds))));
    onDone();
    // `onDone` is the button's own setter, and the rest is fixed for the life of the download.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, error]);

  return null;
}

/**
 * A row as the file writes it: a time as ISO 8601, since Arrow carries a `DATE` or a `TIMESTAMP` as
 * milliseconds from the epoch, and a `DATE` as the day alone.
 */
function written(row: Record<string, unknown>, columns: readonly string[], fields: ReadonlyMap<string, FieldStat>) {
  const out: Record<string, unknown> = {};
  for (const column of columns) {
    const value = row[column];
    const field = fields.get(column);
    const type = field?.type.toUpperCase() ?? "";
    // A `TIME` is a time of day, which Arrow already carries as text.
    if (value == null || field?.kind !== "temporal" || (type.startsWith("TIME") && !type.startsWith("TIMESTAMP"))) {
      out[column] = value;
      continue;
    }
    const date = value instanceof Date ? value : new Date(typeof value === "bigint" ? Number(value) : (value as number));
    out[column] = Number.isNaN(date.getTime()) ? value : type === "DATE" ? date.toISOString().slice(0, 10) : date.toISOString();
  }
  return out;
}

/** The title as a file name: what a file system refuses becomes a dash. */
function fileName(title: string): string {
  return title.replace(/[\\/:*?"<>|]+/g, "-").trim() || "table";
}

function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // After the click has handed the file to the browser: revoked at once, some browsers lose it.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
