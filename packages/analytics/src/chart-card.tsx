"use client";

import { useMosaic } from "@kanzo-tech/mosaic/react";
import { type TableExpr, column, count, desc, literal, Query, sql, type ExprNode, type ExprValue, type Relation } from "@kanzo-tech/mosaic";
import type { RelationExpr } from "./mosaic-provider.js";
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
import { cn, Badge, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@kanzo-tech/ui";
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
import { BAR_LIMIT, type BarSort, type ChartTile, type DashboardChartType, type ValueFormat } from "./dashboard-spec.js";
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
 * calls for and the interactor its scale allows — pick on a band, brush on a range — so the card
 * publishes into the page's selection and dims or filters with it — unless the page says nothing
 * follows a filter (`MosaicProvider`'s `crossfilter`), where it draws no interactor and no hint. Without a series the whole
 * relation stays behind the selection in grey: the context a filtered chart otherwise loses — on a
 * page that filters. Where nothing does, the chart's rows are its question, and a grey whole behind
 * them is a second, larger answer that sets the axis: an Ask answer read under a filter drew its 22
 * comments as a sliver under 40,000. A page that wants the whole beside an answer would reverse it. A card
 * with an `origin` says why the rule proposed it in its description, under an *Automatic* badge,
 * until somebody edits it.
 */
export function ChartCard(props: ChartCardProps) {
  const { relation, fields, card, config, onEdit, actions, className, slot, ...rest } = props;
  const tile = useTile(relation, card, fields);
  // The card's `origin` says which rule proposed it; an edit clears it (`edited`).
  const rationale = rationaleOf(card, fields);
  const filters = useMosaic().crossfilter;

  return (
    <Card
      className={cn("[--space:--spacing(4)] min-w-0 gap-3", className)}
      {...rest}
      slot={slot ?? "chart-card"}
    >
      <CardHeader className="gap-0.5">
        <CardTitle className="min-w-0 font-medium text-sm">
          {/* Read whole, wrapped: an answer's title is its question, and *Comments by browser …* is none. A tile row too short for two lines would reverse it. */}
          <span className="block min-w-0 text-pretty break-words">{tileTitle(card)}</span>
        </CardTitle>
        <CardDescription className="text-xs">
          {[barsShown(card, fields), rationale, filters && CHART_TYPE[card.type].hint].filter(Boolean).join(" · ")}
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
              filters={filters}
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

/**
 * *10 of 3,198 values*: how many bars a bar chart shows of its field's values. `null` for other
 * charts, and where the statistics state no count — `distinct` is 0 then, which is unknown, not none.
 */
export function barsShown(card: ChartTile, fields: readonly FieldStat[]): string | null {
  if (card.type !== "bar") return null;
  const distinct = fields.find((f) => f.name === card.x)?.distinct;
  if (!distinct) return null;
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
 * Ticks at whole numbers only, at most `most` (seven up a chart's side): the axis of a count, which has no half a row. An
 * interval as Plot takes one for `ticks` — `range(lo, hi)` is half-open — stepping 1, 2, 5, 10, 20…
 * Exported for its test, not on the barrel.
 */
export const whole = (most: number) => ({
  floor: Math.floor,
  offset: (x: number, k = 1) => x + k,
  range(lo: number, hi: number) {
    let step = 1;
    while ((hi - lo) / step > most) step *= String(step)[0] === "2" ? 2.5 : 2;
    const out: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v < hi; v += step) out.push(v);
    return out;
  },
});
export const WHOLE = whole(7);

/**
 * A bar chart's value axis runs across, where its labels sit side by side: a few, so *0 20K 40K 60K*
 * fits a panel 300 px wide where seven ran into each other. Ticks counted from the drawn width would
 * reverse it.
 */
const ACROSS = whole(3);

function CardChart({
  table,
  measure: y,
  fields,
  card,
  config,
  reading,
  filters,
}: {
  table: TableExpr;
  /** The relation the page knows the chart by, for the bars' hover box. */
  reading: Relation | null;
  measure: ExprValue;
  fields: readonly FieldStat[];
  card: ChartTile;
  config?: Readonly<Record<string, ChartConfig>>;
  /** Whether the chart draws its interactor: the page's `crossfilter`. */
  filters: boolean;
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
  const behind = filters && !card.color;
  const fill = card.color ?? ACCENT;
  // A horizontal axis title sits under the ticks, so the bottom margin makes room for it.
  const bottom = card.xTitle ? 40 : 24;
  const faceted = fx ? { facetMargin: { left: 8, right: 8 }, margin: { top: 26, right: 8, bottom, left: 44 } } : {};
  const frame = {
    "aria-label": tileTitle(card),
    config: card.color ? seriesConfig : undefined,
    height: HEIGHT,
    margin: { top: card.yTitle ? 16 : 8, right: 12, bottom, left: 44 },
    relation,
    ...faceted,
  };
  const place = card.color ? (card.legend ?? "bottom") : "none";
  // Under the chart, the legend is one of its parts; elsewhere it stands beside it, with the series it names.
  const legend = place === "bottom" ? <ChartLegend /> : null;
  const xTitle = card.xTitle ?? null;
  const yTitle = card.yTitle ?? null;
  const facetAxis = fx ? <ChartFacetX domain={panels} label={null} /> : null;
  const scale = valueScale(card, fields.find((f) => f.name === card.y.field));
  const value = scale.value(y);
  // A mark drawn from a baseline other than 0 names both ends; from 0, Plot stacks it from there.
  const span = (axis: "x" | "y") => (scale.base === undefined ? { [axis]: value } : { [`${axis}1`]: scale.base, [`${axis}2`]: value });

  let chart: React.ReactNode;
  switch (card.type) {
    case "bar": {
      // More bars than fit grow the plot, and the card scrolls it.
      const top = yTitle ? 16 : 4;
      const height = bars.length <= BAR_LIMIT ? HEIGHT : Math.max(HEIGHT, top + bottom + bars.length * BAR_STEP);
      chart = (
        <ChartBarTip bars={bars} field={card.x} format={valueFormat(card)} maxHeight={HEIGHT} measure={y} reading={reading} table={table}>
        <ChartRoot {...frame} height={height} margin={{ top, right: 12, bottom, left: labelBand(bars) }}>
          {behind ? <ChartBarX fill={MUTED} filterBy={null} opacity={0.22} {...span("x")} y={card.x} /> : null}
          <ChartBarX fill={fill} insetBottom={1} order={card.color ? order : undefined} {...span("x")} y={card.x} />
          {filters ? <ChartToggleY /> : null}
          <ChartHighlight />
          <ChartAxisX grid label={xTitle} {...{ ticks: 3, ...scale.axis, ...(scale.axis.ticks === WHOLE ? { ticks: ACROSS } : {}) }} />
          <ChartAxisY domain={bars} label={yTitle} tickFormat={barLabel} />
          {legend}
        </ChartRoot>
        </ChartBarTip>
      );
      break;
    }
    case "line":
    case "area":
      chart = (
        <ChartRoot {...frame}>
          {behind ? (
            <ChartLineY clip={scale.clip} fx={fx} stroke={MUTED} strokeOpacity={0.35} strokeWidth={1} filterBy={null} x={x} y={value} />
          ) : null}
          {card.type === "area" ? (
            <ChartAreaY
              fill={fill}
              fillOpacity={behind ? 0.16 : 0.85}
              fx={fx}
              order={card.color ? order : undefined}
              x={x}
              {...span("y")}
            />
          ) : null}
          {card.type === "line" || behind ? (
            <ChartLineY clip={scale.clip} fx={fx} stroke={card.color ?? ACCENT} strokeWidth={1.5} tip x={x} y={value} />
          ) : null}
          {filters ? <ChartIntervalX /> : null}
          <ChartAxisX label={xTitle} ticks={fx ? 3 : 8} />
          <ChartAxisY grid label={yTitle} {...scale.axis} />
          {facetAxis}
          {legend}
        </ChartRoot>
      );
      break;
    case "histogram":
      chart = (
        <ChartRoot {...frame}>
          {behind ? <ChartRectY fill={MUTED} filterBy={null} fx={fx} inset={0.5} opacity={0.22} x={bin(card.x)} {...span("y")} /> : null}
          {/* A histogram filters by a brush, which a tip does not catch: Plot's own box is enough here. */}
          <ChartRectY fill={fill} fx={fx} inset={0.5} order={card.color ? order : undefined} tip x={bin(card.x)} {...span("y")} />
          {filters ? <ChartIntervalX /> : null}
          <ChartAxisX label={xTitle} ticks={fx ? 3 : 8} />
          <ChartAxisY grid label={yTitle} {...scale.axis} />
          {facetAxis}
          {legend}
        </ChartRoot>
      );
      break;
    case "dot":
    case "regression":
      chart = (
        <ChartRoot {...frame} margin={fx ? frame.margin : { top: yTitle ? 16 : 8, right: 12, bottom: xTitle ? 40 : 32, left: 48 }}>
          <ChartDot clip={scale.clip} fill={fill} fillOpacity={0.35} fx={fx} r={1.7} x={card.x} y={card.y.field} />
          {card.type === "regression" ? (
            <ChartRegressionY ci={0.95} clip={scale.clip} fill={ACCENT} fx={fx} stroke={ACCENT} x={card.x} y={card.y.field} />
          ) : null}
          {filters ? <ChartIntervalXY /> : null}
          <ChartAxisX label={xTitle ?? card.x} ticks={fx ? 3 : 8} />
          <ChartAxisY grid label={yTitle ?? card.y.field ?? null} {...scale.axis} />
          {facetAxis}
          {legend}
        </ChartRoot>
      );
      break;
  }

  if (place === "top" || place === "right") {
    const aside = <ChartLegend className={place === "right" ? "w-28 shrink-0 flex-col items-start" : undefined} config={seriesConfig} />;
    return (
      <div className={place === "right" ? "flex items-start gap-3" : "flex flex-col gap-2"} data-slot="chart-legend-frame">
        {place === "top" ? aside : null}
        <div className="min-w-0 flex-1">{chart}</div>
        {place === "right" ? aside : null}
      </div>
    );
  }
  return chart;
}

/** How a value is written when the card does not say: a share as a percent, a count whole. */
function defaultFormat(card: Pick<ChartTile, "y" | "showAs">): ValueFormat | undefined {
  if (card.showAs) return "percent";
  return card.y.op === "count" || card.y.op === "distinct" ? "integer" : undefined;
}

/** A d3 format per `ValueFormat`, as an axis takes it. */
// A percent keeps the digits it has: a share of one row in thousands is 0.03%, not 0%.
const TICK_FORMAT: Record<ValueFormat, string> = { integer: ",.0f", decimal: ",.2f", percent: "~%" };

/**
 * How a chart's values are written in words — a bar's hover box — as its axis writes them. Unset, a
 * count is whole and anything else keeps up to two decimals. Exported for its test.
 */
export function valueFormat(card: Pick<ChartTile, "format" | "y" | "showAs">): (value: number) => string {
  const format = card.format ?? defaultFormat(card);
  switch (format) {
    case "integer":
      return (n) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });
    case "decimal":
      return (n) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case "percent":
      return (n) => n.toLocaleString(undefined, { style: "percent", maximumSignificantDigits: 3 });
    default:
      return (n) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
}

/**
 * A whole tick, short from a thousand up — *10K*, not *10,000* — through `Intl`'s compact notation:
 * a card in a narrow panel ran seven *10,000*s into each other. The bar's hover box keeps the whole
 * number. A tick that fit at full length in every width would reverse it. Exported for its test.
 */
export const compact = (n: number) =>
  Math.abs(n) < 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 0 }) : n.toLocaleString(undefined, { notation: "compact", maximumFractionDigits: 1 });

/** What a chart's value axis is drawn with, from its card. */
export interface ValueScale {
  /** The value axis's own props: scale, domain, ticks, format. */
  axis: Record<string, unknown>;
  /** The measure as the marks draw it: held inside a one-sided range, so the data sets the other end. */
  value: (measure: ExprValue) => ExprValue;
  /** Where a bar, an area or a column starts, when not at 0: the minimum, or 1 on a log scale. */
  base?: number;
  /** Whether marks past a fixed domain are cut at the frame. */
  clip: boolean;
}

const asExpr = (measure: ExprValue) => (typeof measure === "string" ? column(measure) : measure) as ExprNode;

/**
 * **The value axis of a card** — `format`, `scale`, `min`, `max` and `zero` as Plot takes them.
 * Plot's domain has both ends or none. With both, it is the domain: a bar or a column is held at the
 * edge (`clamp`), a line or a dot is cut there (`clip`). With one, the marks' values are held at that
 * end in SQL, so the data, drawn, sets the other — a line under its minimum runs along the bottom.
 * A scatter knows its field's extent, so its unset end is that. A bar starts from the minimum, or
 * from 1 on a log scale, which has no 0; there a value of 0 or less is not drawn. Exported for its test.
 */
export function valueScale(card: ChartTile, field?: FieldStat): ValueScale {
  const log = card.scale === "log";
  const raw = card.type === "dot" || card.type === "regression";
  const fromBase = card.type === "bar" || card.type === "area" || card.type === "histogram";
  const shown = card.format ?? defaultFormat(card);
  const format = card.format === undefined && !card.showAs ? undefined : TICK_FORMAT[shown!];
  // A count is whole: its axis has no 0.5. A log scale ticks its own powers.
  const whole = !log && shown === "integer";
  const axis: Record<string, unknown> = {
    ...(whole ? { ticks: WHOLE, tickFormat: compact } : {}),
    ...(format && !whole ? { tickFormat: format } : {}),
    ...(log ? { scale: "log" } : {}),
    ...(card.zero ? { zero: true } : {}),
  };
  const { min, max } = card;
  const base = fromBase && (min !== undefined || log) ? (min ?? 1) : undefined;
  let value = (measure: ExprValue): ExprValue => measure;
  let clip = false;

  if (raw) {
    const lo = min ?? field?.min;
    const hi = max ?? field?.max;
    if ((min !== undefined || max !== undefined) && lo !== undefined && hi !== undefined) {
      axis.domain = [lo, hi];
      clip = true;
    }
  } else if (card.showAs && min !== undefined) {
    // A share is at most 1: its maximum is known without the data, so no value is held in SQL —
    // which would hide the window from the mark's aggregate (`isAggregateExpression`).
    Object.assign(axis, { domain: [min, max ?? 1], clamp: true });
  } else if (fromBase) {
    if (max !== undefined) Object.assign(axis, { domain: [base ?? 0, max], clamp: true });
    else if (base !== undefined) value = (m) => sql`greatest(${asExpr(m)}, ${literal(base)})`;
  } else if (min !== undefined && max !== undefined) {
    axis.domain = [min, max];
    clip = true;
  } else if (min !== undefined) {
    value = (m) => sql`greatest(${asExpr(m)}, ${literal(min)})`;
  } else if (max !== undefined) {
    value = (m) => sql`least(${asExpr(m)}, ${literal(max)})`;
  }
  // A log line leaves out what a log scale cannot place, rather than drop to -∞.
  if (log && card.type === "line") {
    const held = value;
    value = (m) => sql`case when ${asExpr(held(m))} > 0 then ${asExpr(held(m))} end`;
  }
  return { axis, value, base, clip };
}
