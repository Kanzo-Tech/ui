import { type TableExpr, avg, clauseInterval, clauseMatch, clausePoints, clauseSemiJoin, desc, binDate, binHistogram, count, div, eq, jsType, literal, max, median, min, mul, Query, sum, type ExprNode, type ExprValue, type FilterExpr } from "@kanzo-tech/mosaic";
import type { JoinResolver, JoinStep, RelationRef } from "@kanzo-tech/relations";
import * as v from "valibot";
import type { FieldStat } from "./field-stats.js";
import { recommend } from "./recommend.js";

/**
 * A dashboard as data: what a host saves, what `Dashboard` renders, what its editor changes.
 *
 * Shaped after Grafana's panel model and Metabase's dashboard JSON — tiles in an ordered layout,
 * each one a kind plus the fields it reads and a width, and a filter row scoping every tile — without
 * their query layer: every tile reads the one relation the `Dashboard` is given, under one
 * crossfilter. Nothing in it is a function or a component, so it survives `JSON.stringify` and a
 * database, and `parseDashboards` is the one way back in.
 */

export const DASHBOARD_CHART_TYPES = ["bar", "line", "area", "histogram", "dot", "regression"] as const;

export type DashboardChartType = (typeof DASHBOARD_CHART_TYPES)[number];

export const DASHBOARD_AGGREGATES = ["count", "distinct", "sum", "avg", "min", "max", "median", "share"] as const;

export type DashboardAggregate = (typeof DASHBOARD_AGGREGATES)[number];

// ── The spec, declared once ──────────────────────────────────────────────────
//
// Every type below is inferred from a schema, so what `parseDashboard` checks and what the compiler
// checks cannot drift apart. The objects are strict: a key the spec does not have is refused rather
// than dropped, so a document is current or it is not read at all.

/**
 * A number per group. `field` is what the aggregate reads (none for `count`); `share` is the
 * percentage of rows whose `field` equals `equals`; `value` is the raw column, for the two charts
 * that plot rows rather than groups. A `count` counts what the relation measures — its root, once
 * per group however many joined rows lead there — or, given a `path`, the step that path reaches:
 * Malloy's `count()` and `path.count()`.
 */
const MeasureSchema = v.pipe(
  v.strictObject({
    op: v.picklist([...DASHBOARD_AGGREGATES, "value"]),
    field: v.optional(v.string()),
    equals: v.optional(v.union([v.string(), v.number(), v.boolean()])),
    path: v.optional(v.string()),
  }),
  v.check((m) => m.op === "count" || m.field !== undefined, "every measure but count names a field"),
  v.check((m) => m.op !== "share" || m.equals !== undefined, "a share names the value it measures"),
  v.check((m) => m.op === "count" || m.path === undefined, "only a count names a path"),
);

export type DashboardMeasure = v.InferOutput<typeof MeasureSchema>;

/** Columns of a three-column row. */
const SpanSchema = v.picklist([1, 2, 3]);

export type TileSpan = v.InferOutput<typeof SpanSchema>;

/** The most rows a tile reads back as rows, and the most `top` keeps. */
export const TILE_ROWS = 1000;

const ScalarSchema = v.union([v.string(), v.pipe(v.number(), v.finite()), v.boolean()]);

/**
 * What a tile is narrowed to, as a dashboard's filters narrow a relation: a pick of values, a range —
 * inclusive, a time as an ISO date — or a search. `field` is a path from the relation's root, and a
 * path off the relation is crossed in (`JoinResolver.crossing`), as a chip on another relation is.
 */
const ConditionSchema = v.union([
  v.strictObject({ field: v.string(), in: v.pipe(v.array(ScalarSchema), v.minLength(1)) }),
  v.strictObject({ field: v.string(), between: v.tuple([v.union([v.number(), v.string()]), v.union([v.number(), v.string()])]) }),
  v.strictObject({ field: v.string(), contains: v.string() }),
]);

export type Condition = v.InferOutput<typeof ConditionSchema>;

/** A value a condition compares a field to. */
export type ConditionValue = v.InferOutput<typeof ScalarSchema>;

/** The most characters a unit takes: a label beside a figure, never a sentence. */
export const UNIT_CHARS = 12;

/** The most characters an axis title takes: a name and its unit, *Latitude (degrees)*. */
export const AXIS_TITLE_CHARS = 40;

/**
 * What a figure is counted in — `€`, `km`, `ft` — written after it. A label only: nothing is
 * converted, and a `share` is a percentage already.
 */
const UnitSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(UNIT_CHARS));

/** An axis's title, free text — what the axis reads and its unit. Named by position, as Sheets names it. */
const AxisTitleSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(AXIS_TITLE_CHARS));

/**
 * The order a bar chart draws its bars in: by the measure, the default, or by the bar's own value.
 * The bars kept (`top`) are always the measure's first; this only orders them.
 */
const SortSchema = v.strictObject({ by: v.picklist(["value", "label"]), dir: v.picklist(["asc", "desc"]) });

export type BarSort = v.InferOutput<typeof SortSchema>;

/** How many bars a bar chart shows when nobody chose: a dozen labels read at a glance. */
export const BAR_LIMIT = 12;

/** How many a tile keeps: of a bar chart, the bars its measure ranks first; of a table, the first rows. */
/** How the value axis writes its numbers; unset, as the measure suggests: whole for a count. */
export const VALUE_FORMATS = ["integer", "decimal", "percent"] as const;

export type ValueFormat = (typeof VALUE_FORMATS)[number];

/** Where a chart with series puts its legend; unset, under the chart. */
export const LEGEND_PLACES = ["top", "right", "bottom", "none"] as const;

export type LegendPlace = (typeof LEGEND_PLACES)[number];

const BoundSchema = v.pipe(v.number(), v.finite());

/** The marks drawn up from a baseline — a bar, an area, a histogram's column — which reach 0 already. */
const FROM_BASE: ReadonlySet<DashboardChartType> = new Set(["bar", "area", "histogram"]);

/**
 * What a chart's value axis can take, for its type and series. A log scale: not a histogram, whose
 * empty bins count 0, nor a stack, whose parts add up from 0. A minimum: not a stack either. *Start at
 * zero*: only a chart not drawn from a baseline, and not under a minimum or a log scale, which set
 * where the axis starts. The spec checks it and the editor greys out what it refuses.
 */
export function valueAxis(card: {
  type: DashboardChartType;
  color?: string;
  min?: number;
  scale?: "log";
  showAs?: "percentOfTotal";
}): { log: boolean; min: boolean; zero: boolean } {
  const fromBase = FROM_BASE.has(card.type);
  const stacked = fromBase && card.color !== undefined;
  return {
    // A share runs from 0 to 1: a log scale of it says nothing a linear one does not.
    log: card.type !== "histogram" && !stacked && card.showAs === undefined,
    min: !stacked,
    zero: !fromBase && card.min === undefined && card.scale !== "log",
  };
}

/**
 * Whether a chart can show each bar as its share of the total: a bar chart, of a measure that adds
 * up — a count or a sum. An average's or a distinct count's parts do not make its whole.
 */
export function canShowShare(card: { type: DashboardChartType; y: { op: string } }): boolean {
  return card.type === "bar" && (card.y.op === "count" || card.y.op === "sum");
}

const TopSchema = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(TILE_ROWS));

const tileBase = {
  /** Stable identity, used as the React key. */
  id: v.string(),
  /** Overrides the title derived from what the tile reads. */
  title: v.optional(v.string()),
  /** The tile's own conditions, under the page's filter: *Physics* in *Physics awards by university*. */
  where: v.optional(v.array(ConditionSchema)),
};

/**
 * A tile in the grid: a chart or a table, as wide as `span`. A figure has no width — the figures are
 * a band of their own above the grid, sharing it equally, so one never stands as tall as a chart.
 */
const gridBase = { ...tileBase, span: SpanSchema };

/** One figure: a measure under the crossfilter, optionally trending along an ordered field. */
const StatTileSchema = v.strictObject({
  ...tileBase,
  kind: v.literal("stat"),
  measure: MeasureSchema,
  /** An ordered field: draws the measure across it as a sparkline, with the last step's change. */
  trend: v.optional(v.string()),
  /** Whether a rise is good news. Default true. */
  goodWhenUp: v.optional(v.boolean()),
  unit: v.optional(UnitSchema),
  /** Writes under the figure how many rows it is read from: *3,211 of 3,218 rows*. Default false. */
  showBase: v.optional(v.boolean()),
  /** Writes under the figure how many rows it leaves out, having no value to read. Default false. */
  showExcluded: v.optional(v.boolean()),
});

/** One chart: a mark type and the fields its channels read. */
const ChartTileSchema = v.pipe(v.strictObject({
  ...gridBase,
  kind: v.literal("chart"),
  type: v.picklist(DASHBOARD_CHART_TYPES),
  x: v.string(),
  y: MeasureSchema,
  /** A few-valued field drawn as series. */
  color: v.optional(v.string()),
  /** A few-valued field drawn as small multiples sharing one pair of scales. */
  facet: v.optional(v.string()),
  /**
   * The `recommend` rule that proposed it, while nobody has changed what it reads: what its
   * *Automatic* badge and its rationale are read from. Set by `autoDashboard`, cleared by an edit.
   */
  origin: v.optional(v.strictObject({ rule: v.string() })),
  /** Keeps the bars the measure ranks first: a bar chart's alone. Unset, it shows `BAR_LIMIT`. */
  top: v.optional(TopSchema),
  /** Orders the bars it keeps: a bar chart's alone. Unset, by the measure, highest first. */
  sort: v.optional(SortSchema),
  /** The horizontal axis's title — the bottom one, whatever the chart draws along it. */
  xTitle: v.optional(AxisTitleSchema),
  /** The vertical axis's title — the left one, whatever the chart draws along it. */
  yTitle: v.optional(AxisTitleSchema),
  /** How the value axis, and a bar's hover box, write the numbers. Unset, as the measure suggests. */
  format: v.optional(v.picklist(VALUE_FORMATS)),
  /** The value axis's scale. Unset, linear. */
  scale: v.optional(v.literal("log")),
  /** Where the value axis starts. Unset, where the data does; a bar starts at 0. */
  min: v.optional(BoundSchema),
  /** Where the value axis ends. Unset, where the data does. */
  max: v.optional(BoundSchema),
  /** Stretches the value axis to 0: a line or a scatter's own choice; a bar starts there already. */
  zero: v.optional(v.literal(true)),
  /** Where the legend of a chart with series goes. Unset, under the chart. */
  legend: v.optional(v.picklist(LEGEND_PLACES)),
  /**
   * Draws each bar as its share of the rows under the filter — every bar's, kept or not, so the
   * share of a dozen kept is still of the whole. Unset, the measure's own value.
   */
  showAs: v.optional(v.literal("percentOfTotal")),
}), v.check((c) => c.top === undefined || c.type === "bar", "only a bar chart keeps a top"),
  v.check((c) => c.sort === undefined || c.type === "bar", "only a bar chart keeps an order"),
  v.check((c) => c.min === undefined || c.max === undefined || c.min < c.max, "the axis's minimum is below its maximum"),
  v.check((c) => c.showAs === undefined || canShowShare(c), "only a bar chart of a count or a sum shows a share of the total"),
  v.check((c) => c.scale === undefined || valueAxis(c).log, "a histogram, a stack or a share has no log scale"),
  v.check((c) => c.min === undefined || valueAxis(c).min, "a stack starts at 0"),
  v.check((c) => c.scale === undefined || c.min === undefined || c.min > 0, "a log scale starts above 0"),
  v.check((c) => c.zero === undefined || valueAxis(c).zero, "only a line or a scatter chooses to start at zero"),
  v.check((c) => c.legend === undefined || c.color !== undefined, "only a chart with series has a legend"));

/** The rows under the selection, as these columns. */
const TableTileSchema = v.strictObject({
  ...gridBase,
  kind: v.literal("table"),
  columns: v.array(v.string()),
  /** Keeps the first rows. */
  top: v.optional(TopSchema),
});

const TileSchema = v.variant("kind", [StatTileSchema, ChartTileSchema, TableTileSchema]);

export type StatTile = v.InferOutput<typeof StatTileSchema>;
export type ChartTile = v.InferOutput<typeof ChartTileSchema>;
export type TableTile = v.InferOutput<typeof TableTileSchema>;
export type Tile = v.InferOutput<typeof TileSchema>;

export type TileKind = Tile["kind"];

/** A tile with a width: what the grid holds, under the band of figures. */
export type GridTile = ChartTile | TableTile;

const FilterSchema = v.strictObject({ field: v.string() });

export type DashboardFilterSpec = v.InferOutput<typeof FilterSchema>;

const DashboardSpecSchema = v.strictObject({
  filters: v.array(FilterSchema),
  /**
   * In layout order. The figures are drawn as one band, in their order here; the charts and tables
   * flow left to right through a three-column grid beneath it, in theirs.
   */
  tiles: v.array(TileSchema),
});

export type DashboardSpec = v.InferOutput<typeof DashboardSpecSchema>;

const DashboardsSchema = v.strictObject({ byRelation: v.record(v.string(), DashboardSpecSchema) });

/**
 * Every dashboard a host keeps, keyed by the relation it is drawn over (`relationKey`): a type's is
 * keyed by the type's name, a joined relation's by its path. One document, written whole.
 */
export type Dashboards = v.InferOutput<typeof DashboardsSchema>;

// ── Reading what a host stored ───────────────────────────────────────────────

/** The first issue in `result`, as one line: where it is, and what was expected there. */
function refusal(what: string, issues: readonly v.BaseIssue<unknown>[]): Error {
  const issue = issues[0]!;
  const at = v.getDotPath(issue);
  return new Error(`not a ${what}${at ? ` at ${at}` : ""}: ${issue.message}`);
}

/**
 * What a host stored for one relation, checked. Throws on anything that is not a current spec,
 * naming the first field that is wrong. Nothing is coerced, defaulted or dropped, and there is no
 * version: a spec saved by an earlier release is refused, and the host deletes it.
 */
export function parseDashboard(saved: unknown): DashboardSpec {
  const result = v.safeParse(DashboardSpecSchema, saved);
  if (!result.success) throw refusal("dashboard spec", result.issues);
  return result.output;
}

/**
 * One tile, checked as `parseDashboard` checks the tiles of a spec: what a tile made outside the
 * editor — an answer to a question — is read through before it is drawn or saved.
 */
export function parseTile(tile: unknown): Tile {
  const result = v.safeParse(TileSchema, tile);
  if (!result.success) throw refusal("tile", result.issues);
  return result.output;
}

/**
 * What a host stored as one document, `{ byRelation }`, checked whole: `null` or `undefined` is no
 * dashboards, and anything else that is not a current document throws, naming the relation and the
 * field. A newer or older document is never half-read and then overwritten by the next edit.
 */
export function parseDashboards(saved: unknown): Dashboards {
  if (saved == null) return { byRelation: {} };
  const result = v.safeParse(DashboardsSchema, saved);
  if (!result.success) throw refusal("dashboards document", result.issues);
  return result.output;
}

// ── The relation the plots read ──────────────────────────────────────────────

/**
 * The names a mark gives its output columns. Mosaic aliases every channel by its own name and
 * groups an aggregating mark by those aliases — `SELECT time_bucket(…) AS "x", count(*) AS "y" …
 * GROUP BY "x"` — and its M4 and pre-aggregation rewrites group by the same names. DuckDB binds a
 * `GROUP BY` name to a column of the relation before an alias of the select list, so on a relation
 * that has a column `x` (a layout's coordinates, say) the group key silently becomes that column and
 * the query is a binder error.
 */
const PLOT_CHANNELS: ReadonlySet<string> = new Set([
  "x", "y", "x1", "x2", "y1", "y2", "fx", "fy", "z", "fill", "stroke",
]);

/**
 * The relation and fields as the plots can read them: the relation itself, or — when it has a column
 * named like a channel — a projection without those columns, so an alias can only ever mean the
 * alias; and the fields without them. A clause naming one of those columns cannot apply to the
 * plots. `Dashboard` does this itself; a host composing the parts over its own relation calls it with
 * `useFieldStats`' answer and hands the parts what it returns.
 */
export function plotRelation(
  table: TableExpr,
  stats: { readonly fields: readonly FieldStat[]; readonly columns: readonly string[] },
): { table: TableExpr; fields: FieldStat[] } {
  const kept = stats.columns.filter((column) => !PLOT_CHANNELS.has(column));
  return {
    table: kept.length === stats.columns.length ? table : Query.from(table).select(...kept),
    fields: stats.fields.filter((field) => !PLOT_CHANNELS.has(field.name)),
  };
}

// ── Measures ─────────────────────────────────────────────────────────────────

/**
 * The SQL a measure compiles to, on a relation whose steps are `steps` (`JoinResolver.steps`). A
 * `count` is a distinct count of the key of the step it counts — the root's, or its `path`'s — once
 * the relation has a hop; on a type alone, whose keys are its rows, it is the row count, which
 * Mosaic can pre-aggregate.
 */
export function measureExpr(measure: DashboardMeasure, steps: readonly JoinStep[]): ExprValue {
  const field = measure.field ?? "";
  switch (measure.op) {
    case "count": {
      const step = steps.find((s) => s.path === (measure.path ?? ""));
      if (measure.path && !step) throw new Error(`the relation has no step ${measure.path} to count`);
      return step && steps.length > 1 ? count(step.key).distinct() : count();
    }
    case "distinct":
      return count(field).distinct();
    case "sum":
      return sum(field);
    case "avg":
      return avg(field);
    case "min":
      return min(field);
    case "max":
      return max(field);
    case "median":
      return median(field);
    case "share":
      return mul(100, div(count().where(eq(field, literal(measure.equals))), count()));
    case "value":
      return field;
  }
}

const OP_LABEL: Record<DashboardMeasure["op"], string> = {
  count: "Count",
  distinct: "Distinct",
  sum: "Total",
  avg: "Mean",
  min: "Min",
  max: "Max",
  median: "Median",
  share: "Share",
  value: "",
};

/**
 * What a measure is called: its aggregate, and its field in `words` — a field's label where the data
 * gives one (`FieldStat.label`), its path otherwise. Without `words` it is the name a tile's rows
 * carry the measure under.
 */
export function measureLabel(measure: DashboardMeasure, words: (path: string) => string = (path) => path): string {
  if (measure.op === "count") return measure.path ? `Count of ${words(measure.path)}` : "Count";
  if (measure.op === "value") return measure.field ? words(measure.field) : "";
  if (measure.op === "share") return `% ${words(measure.field ?? "")} = ${String(measure.equals)}`;
  return `${OP_LABEL[measure.op]} ${words(measure.field ?? "")}`;
}

/** A path in `fields`' words: the field's label where the data gives one, else the path itself. */
export const fieldWords = (fields: readonly FieldStat[] | undefined) => (path: string) =>
  fields?.find((f) => f.name === path)?.label ?? path;

/** A field a trend can run along: a time, or a number with an extent to bin. */
export function trendFields(fields: readonly FieldStat[]): FieldStat[] {
  return fields.filter((f) => f.kind === "temporal" || (isMeasure(f) && f.min !== undefined));
}

/** About two dozen steps: enough for a shape, few enough to read as one. */
const TREND_STEPS = 24;

/**
 * The step a trend groups by. A number with few values is its own step — the hours of a day are
 * twenty-four already — and anything else is binned over its extent, the way Mosaic bins a mark.
 */
export function bucketExpr(field: FieldStat): string | ExprNode | null {
  if (field.min === undefined || field.max === undefined) return field.kind === "numeric" ? field.name : null;
  if (field.kind === "temporal" && jsType(field.type) === "number") {
    // A year stored as its integer, a time by its datatype: binned as the number it is.
    const [from, to] = [new Date(field.min).getUTCFullYear(), new Date(field.max).getUTCFullYear()];
    return field.distinct <= 60 ? field.name : binHistogram(field.name, [from, to], { steps: TREND_STEPS });
  }
  if (field.kind === "temporal") {
    return binDate(field.name, [new Date(field.min), new Date(field.max)], { steps: TREND_STEPS });
  }
  if (field.kind !== "numeric") return null;
  return field.distinct <= 60 ? field.name : binHistogram(field.name, [field.min, field.max], { steps: TREND_STEPS });
}

// ── A tile, compiled ─────────────────────────────────────────────────────────

/** What a tile is read against: the relation's fields, and — for a relation over joins — the page's resolver and the relation as it knows it. */
export interface TileContext {
  readonly fields: readonly FieldStat[];
  /** The relation the tile reads, as the page knows it: what a count's key and a condition off it are read through. */
  readonly relation?: RelationRef | null;
  /** The page's resolver, `selection.resolver`: the one door to the joins. */
  readonly resolver?: JoinResolver;
  /** The page's filter, as a client of the relation is handed it: what `rows` is read under. */
  readonly filter?: FilterExpr;
  /** The most rows `rows` reads. Default `TILE_ROWS`. */
  readonly limit?: number;
}

/** A tile as queries: what every reader of it — a chart's marks, a figure, a table, Ask's rows — reads. */
export type TileQuery =
  | {
      /** The relation narrowed by the tile's own `where` and `top`: what its marks and its rows read. */
      readonly table: TableExpr;
      /** What the tile measures, on that relation: a chart's `y`, a figure's value; none for a table. */
      readonly measure?: ExprValue;
      /** The tile's rows, under `filter`: one per bar or step, the figure, or the table's columns. */
      readonly rows: Query;
    }
  /** What the tile names that the relation cannot read: a field it lacks, or a path the joins do not have. */
  | { readonly missing: readonly string[] };

/** A condition as a predicate on `column`: the clause the dashboard's control of its kind publishes. */
function predicateOf(condition: Condition, column: string): ExprNode {
  const source = {};
  const clause =
    "in" in condition
      ? clausePoints([column], condition.in.map((value) => [value]), { source })
      : "contains" in condition
        ? clauseMatch(column, condition.contains, { source, method: "contains" })
        : clauseInterval(column, condition.between.map((value) => (typeof value === "string" ? new Date(value) : value)) as [number, number], { source });
  return clause.predicate as ExprNode;
}

/** The fields a tile reads, each with where in the tile: what must be the relation's for it to draw. */
function fieldsOf(tile: Tile): string[] {
  const read =
    tile.kind === "stat"
      ? [tile.measure.field, tile.trend]
      : tile.kind === "chart"
        ? [tile.x, tile.y.field, tile.color, tile.facet]
        : tile.columns;
  return read.filter((name): name is string => name !== undefined);
}

/** A tile's measure, and the count's step it names — `undefined` for a table. */
const measureOf = (tile: Tile): DashboardMeasure | undefined =>
  tile.kind === "stat" ? tile.measure : tile.kind === "chart" ? tile.y : undefined;

/**
 * **The one compiler of a tile**: the relation narrowed by the tile's own conditions and its `top`,
 * the measure on it, and the rows a reader of the tile reads — a figure, a row per bar or step (the
 * step a trend groups by, `bucketExpr`, for a line or an area), or the table's columns. A condition
 * on the relation is its clause; one whose path leaves it is read through the branch and crossed in
 * at the step it leaves (`JoinResolver.field`, `crossing`), as a chip on another relation is. `top`
 * ranks a bar chart's bars by its measure, ties by the bar, under the tile's own conditions; the
 * page's filter then narrows what it kept, as it narrows every tile. Every reader is fed from here, so
 * the chart, its figures and the rows Ask describes are one query.
 */
export function tileQuery(table: TableExpr, tile: Tile, context: TileContext): TileQuery {
  const { fields, relation, resolver, filter = [], limit = TILE_ROWS } = context;
  const steps = relation != null && resolver ? resolver.steps(relation) : [];
  const has = new Set(fields.map((f) => f.name));
  const missing = fieldsOf(tile).filter((name) => !has.has(name));
  const measure = measureOf(tile);
  if (measure?.op === "count" && measure.path && !steps.some((s) => s.path === measure.path)) missing.push(measure.path);

  const where: ExprNode[] = [];
  for (const condition of tile.where ?? []) {
    if (has.has(condition.field) || !resolver || relation == null || typeof relation === "string") {
      if (!has.has(condition.field)) missing.push(condition.field);
      else where.push(predicateOf(condition, condition.field));
      continue;
    }
    const at = resolver.field(relation, condition.field);
    if ("code" in at) missing.push(condition.field);
    else if (at.relation === relation) where.push(predicateOf(condition, condition.field));
    else where.push(resolver.crossing(at.relation, [predicateOf(condition, at.column)], relation, at.at));
  }
  if (missing.length > 0) return { missing: [...new Set(missing)] };

  const own = measure && measureExpr(measure, steps);
  // A share is of every bar under the filter: the window sums the measure over all the groups.
  const shared = tile.kind === "chart" && tile.showAs === "percentOfTotal" && own !== undefined;
  const value = shared ? div(own, sum(own).window()) : own;
  let narrowed: TableExpr = where.length > 0 ? Query.from(table).select("*").where(where) : table;
  // The kept bars are the chart's domain; a share keeps the rest in its query, for its total.
  if (tile.kind === "chart" && tile.top !== undefined && value !== undefined && !shared) {
    const ranked = Query.from(narrowed).select(tile.x).groupby(tile.x).orderby(desc(value), tile.x).limit(tile.top);
    narrowed = Query.from(narrowed).select("*").where(clauseSemiJoin(tile.x, ranked, { source: {} }).predicate!);
  }
  if (tile.kind === "table" && tile.top !== undefined) narrowed = Query.from(narrowed).select("*").limit(tile.top);

  const name = measure && measureLabel(measure);
  switch (tile.kind) {
    case "stat":
      return { table: narrowed, measure: value, rows: Query.from(narrowed).select({ [name!]: value! }).where(filter) };
    case "table":
      return { table: narrowed, rows: Query.from(narrowed).select(...tile.columns).where(filter).limit(limit) };
    case "chart": {
      if (tile.type === "dot" || tile.type === "regression") {
        return { table: narrowed, measure: value, rows: Query.from(narrowed).select(tile.x, tile.y.field!).where(filter).limit(limit) };
      }
      const field = fields.find((f) => f.name === tile.x);
      const step: ExprValue = (tile.type === "bar" ? null : field && bucketExpr(field)) ?? tile.x;
      const series = tile.color === undefined ? [] : [tile.color];
      const rows = Query.from(narrowed)
        .select({ [tile.x]: step, ...Object.fromEntries(series.map((c) => [c, c])), [name!]: value! })
        .where(filter)
        .groupby(step, ...series);
      // The rows a reader of the tile reads come in the order the bars are drawn in.
      const ordered =
        tile.sort?.by === "label"
          ? rows.orderby(tile.sort.dir === "desc" ? desc(tile.x) : tile.x)
          : tile.sort?.by === "value"
            ? rows.orderby(tile.sort.dir === "desc" ? desc(name!) : name!, tile.x)
            : tile.top === undefined
              ? rows.orderby(tile.x)
              : rows.orderby(desc(name!), tile.x);
      return { table: narrowed, measure: value, rows: ordered.limit(limit) };
    }
  }
}

// ── What each slot accepts ───────────────────────────────────────────────────

export type DashboardFilterControl = "filter" | "search" | "slider" | "timeline";

/** The control a field filters with, from its stats alone; `null` for one nobody filters by. */
export function filterControl(field: FieldStat): DashboardFilterControl | null {
  if (field.kind === "temporal") return "timeline";
  if (field.kind === "numeric") return field.role === "measure" ? "slider" : null;
  return field.role === "dimension" ? "filter" : "search";
}

const isDimension = (f: FieldStat) => f.kind === "categorical" && f.role === "dimension";
export const isMeasure = (f: FieldStat) => f.kind === "numeric" && f.role === "measure";
const isOrdered = (f: FieldStat) => f.kind === "temporal" || isMeasure(f);

/** Series beyond eight are a table, not more hues; facets beyond six stop being comparable. */
const SERIES_LIMIT = 8;
const FACET_LIMIT = 6;

export type DashboardChannel = "x" | "y" | "color" | "facet";

/** The fields a slot of a chart type accepts, in the order a picker should list them. */
export function channelFields(
  type: DashboardChartType,
  channel: DashboardChannel,
  fields: readonly FieldStat[],
): FieldStat[] {
  const plotsRows = type === "dot" || type === "regression";
  switch (channel) {
    case "x":
      if (type === "bar") return fields.filter(isDimension);
      if (plotsRows) return fields.filter(isMeasure);
      return fields.filter(isOrdered);
    case "y":
      return fields.filter(isMeasure);
    case "color":
      if (type === "regression") return [];
      return fields.filter((f) => isDimension(f) && f.distinct >= 2 && f.distinct <= SERIES_LIMIT);
    case "facet":
      if (type === "bar") return [];
      return fields.filter((f) => isDimension(f) && f.distinct >= 2 && f.distinct <= FACET_LIMIT);
  }
}

/** The aggregates a group can be measured by. `share` needs a value and is written, not picked. */
export const DASHBOARD_PICKABLE_AGGREGATES: readonly DashboardAggregate[] = [
  "count", "distinct", "sum", "avg", "min", "max", "median",
];

function measureValid(measure: DashboardMeasure, fields: readonly FieldStat[]): boolean {
  const field = fields.find((f) => f.name === measure.field);
  switch (measure.op) {
    case "count":
      return true;
    case "distinct":
      return field !== undefined;
    case "share":
      return field !== undefined && field.kind === "categorical";
    case "value":
      return false;
    default:
      return field !== undefined && isMeasure(field);
  }
}

/**
 * A chart made valid for its type: every encoding the type can keep is kept, every one it cannot is
 * replaced by the first field that fits, and an optional one that fits nothing is dropped. `null`
 * when the relation has nothing the type can draw — the picker disables it.
 */
export function normalizeCard(card: ChartTile, fields: readonly FieldStat[]): ChartTile | null {
  const pick = (channel: DashboardChannel, current: string | undefined, not: (string | undefined)[] = []) => {
    const options = channelFields(card.type, channel, fields).filter((f) => !not.includes(f.name));
    return options.find((f) => f.name === current)?.name ?? (channel === "x" || channel === "y" ? options[0]?.name : undefined);
  };
  const x = pick("x", card.x);
  if (!x) return null;

  let y: DashboardMeasure;
  if (card.type === "dot" || card.type === "regression") {
    const field = pick("y", card.y.field, [x]);
    if (!field) return null;
    y = { op: "value", field };
  } else {
    y = measureValid(card.y, fields) ? card.y : { op: "count" };
  }

  const color = card.color && pick("color", card.color, [x]);
  const facet = card.facet && pick("facet", card.facet, [x, color]);
  const next: ChartTile = { ...card, x, y };
  // How many bars and in which order are a bar chart's: another type keeps neither.
  if (card.type !== "bar") {
    delete next.top;
    delete next.sort;
  }
  if (color) next.color = color;
  else delete next.color;
  if (facet) next.facet = facet;
  else delete next.facet;
  if (!canShowShare(next)) delete next.showAs;
  // What the value axis keeps is what its type and series allow (`valueAxis`).
  if (!valueAxis(next).log) delete next.scale;
  if (!valueAxis(next).min || (next.scale === "log" && next.min !== undefined && next.min <= 0)) delete next.min;
  if (next.min !== undefined && next.max !== undefined && next.min >= next.max) delete next.max;
  if (!valueAxis(next).zero) delete next.zero;
  if (!next.color) delete next.legend;
  return next;
}

// ── The automatic dashboard ──────────────────────────────────────────────────

/**
 * The chart a field gets on its own — the best the rules propose for it alone — or `null` for a
 * field no rule draws by itself, such as a key.
 */
export function cardFor(field: FieldStat): ChartTile | null {
  return recommend([field])[0]?.spec ?? null;
}

/**
 * The tile an edit saves: `after`, without the `origin` of a tile somebody changed. Its width is
 * layout and does not count — neither does where it sits — so a proposed chart widened is still the
 * proposal; anything else it reads, or a title, makes it the reader's.
 */
export function edited(before: Tile | undefined, after: Tile): Tile {
  if (after.kind !== "chart" || !after.origin) return after;
  if (before?.kind === "chart" && reads(before) === reads(after)) return after;
  const mine = { ...after };
  delete mine.origin;
  return mine;
}

/** What a chart reads and is called — everything an edit can change but its width. */
const reads = (t: ChartTile) => JSON.stringify([t.type, t.x, t.y.op, t.y.field, t.y.equals, t.color, t.facet, t.title]);

/** Widens the last tile of every three-column row so no row ends in a hole. */
function pack(tiles: GridTile[]): GridTile[] {
  let used = 0;
  const out = tiles.map((tile) => ({ ...tile }));
  out.forEach((tile, i) => {
    if (used + tile.span > 3) {
      const previous = out[i - 1];
      if (previous) previous.span = (previous.span + 3 - used) as TileSpan;
      used = 0;
    }
    used += tile.span;
  });
  const last = out[out.length - 1];
  if (last && used < 3) last.span = (last.span + 3 - used) as TileSpan;
  return out;
}

const CARD_LIMIT = 6;
/** The band of figures: the count and two means. */
const STAT_LIMIT = 3;

/** The table a relation gets by default: its first eight fields, categories first. */
export function detailColumns(fields: readonly FieldStat[]): string[] {
  const dimensions = fields.filter((f) => isDimension(f) && f.distinct >= 2);
  const temporal = fields.filter((f) => f.kind === "temporal");
  const searchable = fields.filter((f) => f.kind === "categorical" && f.role === "identifier");
  return [...dimensions, ...temporal, ...fields.filter(isMeasure), ...searchable].slice(0, 8).map((f) => f.name);
}

/**
 * The dashboard a relation gets before anyone has edited one — Metabase's X-ray, from the stats
 * alone: a filter per kind of field, a row of figures (the mean of the first measures), the first
 * charts `recommend` proposes for an overview, and the first columns as a table. No count among the
 * figures: how many rows the filters keep is the page's one count, the `FilterBar` readout, and a
 * *Rows* tile beside it was the same figure twice. A reader who wants it on the board adds it.
 */
export function autoDashboard(fields: readonly FieldStat[]): DashboardSpec {
  const temporal = fields.filter((f) => f.kind === "temporal");
  const dimensions = fields.filter((f) => isDimension(f) && f.distinct >= 2);
  const measures = fields.filter(isMeasure);
  const searchable = fields.filter((f) => f.kind === "categorical" && f.role === "identifier");
  const trend = temporal[0]?.name;

  const filters = [temporal[0], ...dimensions.slice(0, 3), searchable[0], ...measures.slice(0, 2)]
    .filter((f): f is FieldStat => f !== undefined)
    .slice(0, 6)
    .map((f) => ({ field: f.name }));

  const stats: StatTile[] = [
    ...measures.slice(0, STAT_LIMIT).map((f): StatTile => ({
      id: `stat-${f.name}`,
      kind: "stat",
      measure: { op: "avg", field: f.name },
      trend,
    })),
  ];

  const cards = recommend(fields, "overview")
    .slice(0, CARD_LIMIT)
    .map(({ spec, rule }, i): ChartTile => ({ ...spec, id: `card-${i}`, origin: { rule } }));

  const columns = detailColumns(fields);
  const table: TableTile[] = columns.length ? [{ id: "rows", kind: "table", span: 3, columns }] : [];
  return { filters, tiles: [...stats, ...pack(cards), ...table] };
}
