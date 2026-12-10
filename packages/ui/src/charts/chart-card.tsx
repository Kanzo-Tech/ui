"use client";

import { type TableExpr, count, desc, Query, type ExprValue } from "@kanzo-tech/mosaic";
import type { RelationExpr, RelationRef } from "@kanzo-tech/relations";
import type React from "react";
import { bin } from "./chart-bin.js";
import {
  ChartAreaIcon,
  ChartBarBigIcon,
  ChartColumnIcon,
  ChartLineIcon,
  ChartScatterIcon,
  ChartSplineIcon,
} from "lucide-react";
import { cn } from "../lib/cn.js";
import { Badge } from "../simples/badge.js";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "../simples/card.js";
import { Skeleton } from "../simples/skeleton.js";
import { ChartAxisX, ChartAxisY, ChartFacetX } from "./chart-axes.js";
import { ChartBarTip } from "./chart-bar-tip.js";
import type { ChartConfig } from "./chart-config.js";
import { ChartIntervalX, ChartIntervalXY, ChartHighlight, ChartToggleY } from "./chart-interactors.js";
import { ChartLegend } from "./chart-legend.js";
import { ChartAreaY, ChartBarX, ChartDot, ChartLineY, ChartRectY, ChartRegressionY } from "./chart-marks.js";
import { ChartRoot } from "./chart-root.js";
import { MosaicClients } from "./mosaic-provider.js";
import { chartTableKey } from "./chart-spec.js";
import { EditTileButton } from "./edit-tile-button.js";
import { BAR_LIMIT, type BarSort, type ChartTile, type DashboardChartType } from "./dashboard-spec.js";
import type { FieldStat } from "./field-stats.js";
import { rationale as rationaleOf } from "./recommend.js";
import { tileTitle } from "./tile-kinds.js";
import { useChartQuery } from "./use-chart-query.js";
import { useTile } from "./use-tile.js";

export interface ChartCardProps extends Omit<React.ComponentProps<typeof Card>, "onChange"> {
  /** The relation the chart reads, as `ChartRoot` takes it. */
  relation: RelationExpr;
  fields: readonly FieldStat[];
  card: ChartTile;
  /**
   * Per-field series vocabulary — labels, icons and reserved colours for a field drawn as `color`,
   * the way a status column wants its own palette. Fields without one take the categorical scheme
   * in order of frequency over the whole relation, so a filter never repaints a survivor.
   */
  config?: Readonly<Record<string, ChartConfig>>;
  /** Puts an edit button in the header; the host opens the editor. */
  onEdit?: () => void;
  /** The host's own controls in the header, beside the title and before the pencil — icon buttons, as the pencil is. */
  actions?: React.ReactNode;
}

/** Each chart type's name, icon and gesture — what a card says under its title and the editor lists. */
export const CHART_TYPE: Record<DashboardChartType, { label: string; icon: typeof ChartLineIcon; hint: string }> = {
  bar: { label: "Bar", icon: ChartBarBigIcon, hint: "Click a bar to filter" },
  line: { label: "Line", icon: ChartLineIcon, hint: "Drag to filter a range" },
  area: { label: "Area", icon: ChartAreaIcon, hint: "Drag to filter a range" },
  histogram: { label: "Histogram", icon: ChartColumnIcon, hint: "Drag to filter a range" },
  dot: { label: "Scatter", icon: ChartScatterIcon, hint: "Drag a box to filter" },
  regression: { label: "Fit", icon: ChartSplineIcon, hint: "Drag a box to filter · the fit and its band are SQL aggregates" },
};

/**
 * One `ChartTile`, drawn. The chart is a `ChartRoot` with the marks the type
 * calls for and the interactor its scale allows — pick on a band, brush on a range — so every card
 * publishes into the page's selection and dims or filters with it. Without a series the whole
 * relation stays behind the selection in grey: the context a filtered chart otherwise loses. A card
 * with an `origin` says why the rule proposed it in its description, under an *Automatic* badge,
 * until somebody edits it.
 */
export function ChartCard(props: ChartCardProps) {
  const { relation, fields, card, config, onEdit, actions, className, slot, ...rest } = props;
  const tile = useTile(relation, card, fields);
  // The card's `origin` says which rule proposed it; an edit clears it (`edited`).
  const rationale = rationaleOf(card, fields);

  return (
    <Card
      className={cn("[--space:--spacing(4)] min-w-0 gap-3", className)}
      {...rest}
      slot={slot ?? "chart-card"}
    >
      <CardHeader className="gap-0.5">
        <CardTitle className="truncate font-medium text-sm">{tileTitle(card, fields)}</CardTitle>
        <CardDescription className="text-xs">
          {[barsShown(card, fields), rationale, CHART_TYPE[card.type].hint].filter(Boolean).join(" · ")}
        </CardDescription>
        {onEdit || rationale || actions ? (
          <CardAction className="-my-1 flex items-center gap-1">
            {rationale ? (
              <Badge size="sm" variant="secondary">
                Automatic
              </Badge>
            ) : null}
            {actions}
            {onEdit ? <EditTileButton label="Edit chart" onClick={onEdit} /> : null}
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        {"missing" in tile.query ? (
          <p className="flex h-[220px] items-center justify-center text-center text-muted-foreground text-sm">
            {`The relation has no ${tile.query.missing.join(", ")} any more.`}
          </p>
        ) : (
          // The marks read the tile's own question, and are clients of the relation it narrows.
          <MosaicClients relation={tile.relation ?? undefined}>
            <CardChart
              card={card}
              config={config}
              fields={fields}
              measure={tile.query.measure!}
              reading={tile.relation}
              table={tile.query.table}
            />
          </MosaicClients>
        )}
      </CardContent>
    </Card>
  );
}

const HEIGHT = 220;
const MUTED = "var(--muted-foreground)";
const ACCENT = "var(--chart-1)";
const SERIES_LIMIT = 8;
const FACET_LIMIT = 6;

/** A bar's height in px when there are more bars than fit: a label's line, and a gap. */
const BAR_STEP = 18;

/** *10 of 3,198 values*: how many bars a bar chart shows of its field's values. `null` for other charts. */
export function barsShown(card: ChartTile, fields: readonly FieldStat[]): string | null {
  if (card.type !== "bar") return null;
  const distinct = fields.find((f) => f.name === card.x)?.distinct;
  if (distinct === undefined) return null;
  const shown = Math.min(card.top ?? BAR_LIMIT, distinct);
  return `${shown.toLocaleString()} of ${distinct.toLocaleString()} values`;
}

/**
 * The bars kept, in the order the chart draws them. They come ranked by the measure, highest first:
 * reversed for lowest first, or ordered by their own value. Exported for its test.
 */
export function orderBars(bars: readonly string[], sort: BarSort | undefined): string[] {
  if (sort === undefined || (sort.by === "value" && sort.dir === "desc")) return [...bars];
  if (sort.by === "value") return [...bars].reverse();
  const byLabel = [...bars].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return sort.dir === "asc" ? byLabel : byLabel.reverse();
}

/** The most frequent values of a field over the whole relation — a stable domain, whatever the filter. */
function useTopValues(table: TableExpr, field: string | undefined, by: ExprValue, limit: number, skip = false) {
  const { rows } = useChartQuery({
    deps: [chartTableKey(table), field, String(by), limit, skip],
    filterBy: null,
    query: () =>
      field === undefined || skip
        ? null
        : Query.from(table).select({ value: field, by }).groupby(field).orderby(desc(by)).limit(limit),
  });
  if (field === undefined || skip) return [];
  return rows === null ? null : rows.map((row) => String(row.value));
}

/** The most characters a bar's label shows: its band grows to fit them before one is cut. */
const LABEL_CHARS = 28;

/** A bar's label, cut at `LABEL_CHARS`. Exported for its test, not on the barrel. */
export const barLabel = (text: unknown) => {
  const s = String(text);
  return s.length > LABEL_CHARS ? `${s.slice(0, LABEL_CHARS - 1)}…` : s;
};

/** The label band's width: the longest label as drawn, at about 6.5px a character at the axis's size. */
export const labelBand = (labels: readonly unknown[]) => Math.max(40, 12 + 6.5 * Math.max(0, ...labels.map((v) => barLabel(v).length)));

/**
 * Ticks at whole numbers only, at most seven: the axis of a count, which has no half a row. An
 * interval as Plot takes one for `ticks` — `range(lo, hi)` is half-open — stepping 1, 2, 5, 10, 20…
 * Exported for its test, not on the barrel.
 */
export const WHOLE = {
  floor: Math.floor,
  offset: (x: number, k = 1) => x + k,
  range(lo: number, hi: number) {
    let step = 1;
    while ((hi - lo) / step > 7) step *= String(step)[0] === "2" ? 2.5 : 2;
    const out: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v < hi; v += step) out.push(v);
    return out;
  },
};

function CardChart({
  table,
  measure: y,
  fields,
  card,
  config,
  reading,
}: {
  table: TableExpr;
  /** The relation the page knows the chart by, for the bars' hover box. */
  reading: RelationRef | null;
  measure: ExprValue;
  fields: readonly FieldStat[];
  card: ChartTile;
  config?: Readonly<Record<string, ChartConfig>>;
}) {
  const relation = table;
  const given = card.color ? config?.[card.color] : undefined;
  const ranked = useTopValues(table, card.type === "bar" ? card.x : undefined, y, card.top ?? BAR_LIMIT);
  const series = useTopValues(table, card.color, count(), SERIES_LIMIT, given !== undefined);
  const panels = useTopValues(table, card.facet, count(), FACET_LIMIT);
  if (ranked === null || series === null || panels === null) return <Skeleton aria-busy className="h-[220px] w-full" />;
  const bars = orderBars(ranked, card.sort);

  const seriesConfig: ChartConfig =
    given ?? Object.fromEntries(series.map((value) => [value, { label: value }]));
  const order = Object.keys(seriesConfig);
  const field = fields.find((f) => f.name === card.x);
  const binned = field?.kind === "temporal" || (field?.distinct ?? 0) > 60;
  const x = binned ? bin(card.x) : card.x;
  const fx = card.facet;
  const behind = !card.color;
  const fill = card.color ?? ACCENT;
  // A horizontal axis title sits under the ticks, so the bottom margin makes room for it.
  const bottom = card.xTitle ? 40 : 24;
  const faceted = fx ? { facetMargin: { left: 8, right: 8 }, margin: { top: 26, right: 8, bottom, left: 44 } } : {};
  const frame = {
    "aria-label": tileTitle(card, fields),
    config: card.color ? seriesConfig : undefined,
    height: HEIGHT,
    margin: { top: card.yTitle ? 16 : 8, right: 12, bottom, left: 44 },
    relation,
    ...faceted,
  };
  const legend = card.color ? <ChartLegend /> : null;
  const xTitle = card.xTitle ?? null;
  const yTitle = card.yTitle ?? null;
  // A count is whole: its axis has no 0.5.
  const whole = card.y.op === "count" || card.y.op === "distinct" ? { ticks: WHOLE, tickFormat: ",d" } : {};
  const facetAxis = fx ? <ChartFacetX domain={panels} label={null} /> : null;

  switch (card.type) {
    case "bar": {
      // More bars than fit grow the plot, and the card scrolls it.
      const top = yTitle ? 16 : 4;
      const height = bars.length <= BAR_LIMIT ? HEIGHT : Math.max(HEIGHT, top + bottom + bars.length * BAR_STEP);
      return (
        <ChartBarTip bars={bars} field={card.x} maxHeight={HEIGHT} measure={y} reading={reading} table={table}>
        <ChartRoot {...frame} height={height} margin={{ top, right: 12, bottom, left: labelBand(bars) }}>
          {behind ? <ChartBarX fill={MUTED} filterBy={null} opacity={0.22} x={y} y={card.x} /> : null}
          <ChartBarX fill={fill} insetBottom={1} order={card.color ? order : undefined} x={y} y={card.x} />
          <ChartToggleY />
          <ChartHighlight />
          <ChartAxisX grid label={xTitle} ticks={5} {...whole} />
          <ChartAxisY domain={bars} label={yTitle} tickFormat={barLabel} />
          {legend}
        </ChartRoot>
        </ChartBarTip>
      );
    }
    case "line":
    case "area":
      return (
        <ChartRoot {...frame}>
          {behind ? (
            <ChartLineY fx={fx} stroke={MUTED} strokeOpacity={0.35} strokeWidth={1} filterBy={null} x={x} y={y} />
          ) : null}
          {card.type === "area" ? (
            <ChartAreaY
              fill={fill}
              fillOpacity={behind ? 0.16 : 0.85}
              fx={fx}
              order={card.color ? order : undefined}
              x={x}
              y={y}
            />
          ) : null}
          {card.type === "line" || behind ? (
            <ChartLineY fx={fx} stroke={card.color ?? ACCENT} strokeWidth={1.5} tip x={x} y={y} />
          ) : null}
          <ChartIntervalX />
          <ChartAxisX label={xTitle} ticks={fx ? 3 : 8} />
          <ChartAxisY grid label={yTitle} {...whole} />
          {facetAxis}
          {legend}
        </ChartRoot>
      );
    case "histogram":
      return (
        <ChartRoot {...frame}>
          {behind ? <ChartRectY fill={MUTED} filterBy={null} fx={fx} inset={0.5} opacity={0.22} x={bin(card.x)} y={y} /> : null}
          {/* A histogram filters by a brush, which a tip does not catch: Plot's own box is enough here. */}
          <ChartRectY fill={fill} fx={fx} inset={0.5} order={card.color ? order : undefined} tip x={bin(card.x)} y={y} />
          <ChartIntervalX />
          <ChartAxisX label={xTitle} ticks={fx ? 3 : 8} />
          <ChartAxisY grid label={yTitle} {...whole} />
          {facetAxis}
          {legend}
        </ChartRoot>
      );
    case "dot":
    case "regression":
      return (
        <ChartRoot {...frame} margin={fx ? frame.margin : { top: yTitle ? 16 : 8, right: 12, bottom: xTitle ? 40 : 32, left: 48 }}>
          <ChartDot fill={fill} fillOpacity={0.35} fx={fx} r={1.7} x={card.x} y={card.y.field} />
          {card.type === "regression" ? (
            <ChartRegressionY ci={0.95} fill={ACCENT} fx={fx} stroke={ACCENT} x={card.x} y={card.y.field} />
          ) : null}
          <ChartIntervalXY />
          <ChartAxisX label={xTitle ?? card.x} ticks={fx ? 3 : 8} />
          <ChartAxisY grid label={yTitle ?? card.y.field ?? null} />
          {facetAxis}
          {legend}
        </ChartRoot>
      );
  }
}
