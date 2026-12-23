"use client";

import { type ExprValue, type TableExpr, Query, count } from "@kanzo-tech/mosaic";
import type { Relation } from "@kanzo-tech/mosaic";
import type { RelationExpr } from "./mosaic-provider.js";
import type React from "react";
import { useLocale, StatDelta, StatDescription, StatLabel, StatRoot, StatTrend } from "@kanzo-tech/ui";
import { ChartStat } from "./chart-stat.js";
import { chartTableKey } from "./chart-spec.js";
import { EditTileButton } from "./edit-tile-button.js";
import { bucketExpr, type StatTile } from "./dashboard-spec.js";
import { TileTitle } from "./tile-title.js";
import type { FieldStat } from "./field-stats.js";
import { MosaicClients } from "./mosaic-provider.js";
import { useChartQuery } from "./use-chart-query.js";
import { useTile } from "./use-tile.js";

export interface DashboardStatProps extends Omit<React.ComponentProps<typeof StatRoot>, "onChange"> {
  /** The relation the measure is read from, as `ChartRoot` takes it. */
  relation: RelationExpr;
  fields: readonly FieldStat[];
  stat: StatTile;
  /** Puts an edit button beside the label; the host opens the editor. */
  onEdit?: () => void;
  /** Saves a change made on the figure itself: its title, renamed in place. Without it the title is text. */
  onChange?: (stat: StatTile) => void;
  /** The host's own controls beside the label, before the pencil — icon buttons, as the pencil is. */
  actions?: React.ReactNode;
}

/**
 * A `StatTile`, drawn with the `Stat` parts: the measure under the crossfilter as the
 * figure, and — given a `trend` — the same measure along it as a sparkline, with the last step's
 * change against the one before as the delta. Metabase's trend card, which compares periods in the
 * period's own unit rather than inventing one the relation does not have.
 */
export function DashboardStat(props: DashboardStatProps) {
  const { relation, fields, stat, onEdit, onChange, actions, ...rest } = props;
  const header = Boolean(onEdit || actions);
  const share = stat.measure.op === "share";
  const { locale } = useLocale();
  const format = share
    ? (v: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1, style: "percent" }).format(v / 100)
    : stat.measure.op === "count" || stat.measure.op === "distinct"
      ? undefined
      : (v: number) => v.toLocaleString(locale, { maximumFractionDigits: 1, notation: Math.abs(v) >= 10_000 ? "compact" : "standard" });
  const trend = fields.find((f) => f.name === stat.trend);
  const tile = useTile(relation, stat, fields);
  const basis = statBasis(stat);

  return (
    <StatRoot {...rest}>
      <StatLabel className={header ? "col-end-3" : undefined}>
        <TileTitle className="text-muted-foreground" onChange={onChange} tile={stat} />
      </StatLabel>
      {header ? (
        <div className="col-start-3 -my-1 flex items-center justify-end gap-1">
          {actions}
          {onEdit ? <EditTileButton label="Edit figure" onClick={onEdit} /> : null}
        </div>
      ) : null}
      {"missing" in tile.query ? (
        <p className="col-span-full text-muted-foreground text-sm">{`The relation has no ${tile.query.missing.join(", ")} any more.`}</p>
      ) : (
        // The figure reads the tile's own question, and is a client of the relation it narrows.
        <MosaicClients relation={tile.relation ?? undefined}>
          <ChartStat format={format} relation={tile.query.table} unit={share ? undefined : stat.unit} value={tile.query.measure!} />
          {trend ? (
            <Trend
              field={trend}
              goodWhenUp={stat.goodWhenUp}
              measure={tile.query.measure!}
              reading={tile.relation}
              table={tile.query.table}
              unit={share ? "pp" : undefined}
            />
          ) : null}
          {basis ? (
            <Basis
              field={basis}
              reading={tile.relation}
              showBase={stat.showBase === true}
              showExcluded={stat.showExcluded === true}
              table={tile.query.table}
            />
          ) : null}
        </MosaicClients>
      )}
    </StatRoot>
  );
}

function Trend({
  table,
  reading,
  field,
  measure,
  unit,
  goodWhenUp,
}: {
  table: TableExpr;
  reading: Relation | null;
  field: FieldStat;
  measure: ExprValue;
  unit?: string;
  goodWhenUp?: boolean;
}) {
  const bucket = bucketExpr(field);
  const { rows } = useChartQuery({
    relation: reading,
    deps: [chartTableKey(table), String(bucket), String(measure)],
    query: (filter) =>
      bucket === null
        ? null
        : Query.from(table)
            .select({ step: bucket, value: measure })
            .where(filter)
            // Grouped by the expression, since a relation may have a column called `step`; ordered by
            // the alias, which ORDER BY prefers and Mosaic's pre-aggregation keeps resolvable.
            .groupby(bucket)
            .orderby("step"),
  });
  const values = (rows ?? []).map((row) => Number(row.value ?? 0));
  const [previous, last] = values.slice(-2);

  return (
    <>
      <StatTrend values={values} />
      {previous !== undefined && last !== undefined ? (
        <StatDelta goodWhenUp={goodWhenUp} unit={unit} value={last - previous}>
          vs previous {field.name}
        </StatDelta>
      ) : null}
    </>
  );
}

/**
 * The field a figure's rows are counted against when it says how many it reads and leaves out — the
 * measure's own field — or `null` when there is nothing to say: neither is asked for, or the measure
 * is a count of rows, which leaves no row out.
 */
export function statBasis(stat: StatTile): string | null {
  if (stat.showBase !== true && stat.showExcluded !== true) return null;
  const { op, field } = stat.measure;
  if (op === "count" || field === undefined) return null;
  return field;
}

/** *3,211 of 3,218 rows · 7 left out*: the rows under the selection, and those with no value in `field`. */
export function basisText(n: number, valid: number, show: { base: boolean; excluded: boolean }): string {
  const parts: string[] = [];
  if (show.base) parts.push(`${valid.toLocaleString()} of ${n.toLocaleString()} rows`);
  if (show.excluded) parts.push(`${(n - valid).toLocaleString()} left out`);
  return parts.join(" · ");
}

function Basis({
  table,
  reading,
  field,
  showBase,
  showExcluded,
}: {
  table: TableExpr;
  reading: Relation | null;
  field: string;
  showBase: boolean;
  showExcluded: boolean;
}) {
  const { row } = useChartQuery({
    relation: reading,
    deps: [chartTableKey(table), field],
    // `count(field)` skips the rows whose field is NULL: what the measure could not read.
    query: (filter) => Query.from(table).select({ n: count(), valid: count(field) }).where(filter),
  });
  if (!row) return null;
  return (
    <StatDescription className="text-xs" slot="stat-basis">
      {basisText(Number(row.n ?? 0), Number(row.valid ?? 0), { base: showBase, excluded: showExcluded })}
    </StatDescription>
  );
}
