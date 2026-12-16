"use client";

import { asc, desc, Query, type Relation } from "@kanzo-tech/mosaic";
import { DownloadIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Spinner } from "@kanzo-tech/ui";
import { chartTableKey } from "./chart-spec.js";
import { toCsv } from "./csv.js";
import type { DetailTableView } from "./detail-table.js";
import type { FieldStat } from "./field-stats.js";
import { useRelation, type RelationExpr } from "./mosaic-provider.js";
import { useChartQuery } from "./use-chart-query.js";

export interface TableExportProps {
  /** What the table reads, as `DetailTable` takes it. */
  relation: RelationExpr;
  /** The relation the page knows it by, so the export follows the same filters as the table. */
  reading: Relation | null;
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
  const done = useCallback(() => setAsked(false), []);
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
      {asked ? <Download {...props} columns={shown} onDone={done} /> : null}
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
  // One file per press: the effect may run again before the button takes this client away.
  const saved = useRef(false);

  useEffect(() => {
    if (saved.current) return;
    // A failure has reached the page's `onFailure` already, through the client.
    if (error !== undefined) {
      saved.current = true;
      onDone();
      return;
    }
    if (rows === null) return;
    saved.current = true;
    const kinds = new Map(fields.map((f) => [f.name, f]));
    save(`${fileName(title)}.csv`, toCsv(columns, rows.map((row) => written(row, columns, kinds))));
    onDone();
  }, [rows, error, columns, fields, title, onDone]);

  return null;
}

/**
 * A row as the file writes it: a `date` as its day and a `timestamp` as an instant, both ISO 8601,
 * since Arrow carries them as milliseconds from the epoch. A `year` and a `time` are written as they
 * came.
 */
function written(row: Record<string, unknown>, columns: readonly string[], fields: ReadonlyMap<string, FieldStat>) {
  const out: Record<string, unknown> = {};
  for (const column of columns) {
    const value = row[column];
    const field = fields.get(column);
    if (value == null || field?.kind !== "temporal" || (field.dataType !== "date" && field.dataType !== "timestamp")) {
      out[column] = value;
      continue;
    }
    const date = value instanceof Date ? value : new Date(typeof value === "bigint" ? Number(value) : (value as number));
    out[column] = Number.isNaN(date.getTime()) ? value : field.dataType === "date" ? date.toISOString().slice(0, 10) : date.toISOString();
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
