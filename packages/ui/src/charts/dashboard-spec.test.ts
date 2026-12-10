import { describe, expect, it } from "vitest";
import {
  autoDashboard,
  bucketExpr,
  channelFields,
  filterControl,
  measureExpr,
  normalizeCard,
  parseDashboard,
  parseDashboards,
  plotRelation,
  tileQuery,
  type ChartTile,
} from "./dashboard-spec.js";
import { JoinResolver, type JoinGraph, type Relation } from "@kanzo-tech/relations";
import { Query, count, isAggregateExpression, verbatim, type ExprNode } from "@uwdata/mosaic-sql";
import type { FieldStat } from "./field-stats.js";

const F = (name: string, kind: FieldStat["kind"], role: FieldStat["role"], distinct: number, extent?: [number, number]): FieldStat => ({
  name,
  type: kind === "numeric" ? "DOUBLE" : kind === "temporal" ? "TIMESTAMP" : "VARCHAR",
  kind,
  role,
  distinct,
  ...(extent ? { min: extent[0], max: extent[1] } : {}),
});

const FIELDS = [
  F("region", "categorical", "dimension", 6),
  F("beast", "categorical", "dimension", 40),
  F("email", "categorical", "identifier", 900),
  F("seen", "temporal", "dimension", 800, [Date.UTC(2024, 0, 1), Date.UTC(2024, 11, 31)]),
  F("bounty", "numeric", "measure", 300, [0, 500]),
  F("leagues", "numeric", "measure", 200, [0, 10]),
];

const card = (patch: Partial<ChartTile>): ChartTile => ({ id: "c", kind: "chart", span: 1, type: "bar", x: "region", y: { op: "count" }, ...patch });

describe("filterControl", () => {
  it("gives a time a timeline, a category a facet, a key a search and a measure a slider", () => {
    expect(FIELDS.map((f) => filterControl(f))).toEqual(["filter", "filter", "search", "timeline", "slider", "slider"]);
    expect(filterControl(F("id", "numeric", "identifier", 1000))).toBeNull();
  });
});

describe("channelFields", () => {
  it("offers bars the categories, a line the ordered fields, a scatter the measures", () => {
    const names = (fs: FieldStat[]) => fs.map((f) => f.name);
    expect(names(channelFields("bar", "x", FIELDS))).toEqual(["region", "beast"]);
    expect(names(channelFields("line", "x", FIELDS))).toEqual(["seen", "bounty", "leagues"]);
    expect(names(channelFields("dot", "x", FIELDS))).toEqual(["bounty", "leagues"]);
  });

  it("caps series at eight and panels at six, and gives neither to the chart that cannot take them", () => {
    expect(channelFields("line", "color", FIELDS).map((f) => f.name)).toEqual(["region"]);
    expect(channelFields("regression", "color", FIELDS)).toEqual([]);
    expect(channelFields("bar", "facet", FIELDS)).toEqual([]);
    expect(channelFields("area", "facet", FIELDS).map((f) => f.name)).toEqual(["region"]);
  });
});

describe("normalizeCard", () => {
  it("keeps what the new type can keep and replaces what it cannot", () => {
    expect(normalizeCard(card({ type: "line", color: "region" }), FIELDS)).toMatchObject({ x: "seen", color: "region" });
    expect(normalizeCard(card({ type: "regression", x: "bounty" }), FIELDS)).toMatchObject({
      x: "bounty",
      y: { op: "value", field: "leagues" },
    });
  });

  it("keeps how many bars and their order on a bar chart, and drops both off it", () => {
    const bars = card({ type: "bar", top: 50, sort: { by: "label", dir: "asc" } });
    expect(normalizeCard(bars, FIELDS)).toMatchObject({ top: 50, sort: { by: "label", dir: "asc" } });
    const line = normalizeCard({ ...bars, type: "line" }, FIELDS)!;
    expect("top" in line || "sort" in line).toBe(false);
  });

  it("drops what the value axis of the new type or series cannot keep", () => {
    const line = card({ type: "line", x: "seen", scale: "log", zero: undefined, min: 2, max: 9, format: "decimal" });
    // A histogram has no log scale; its minimum and maximum stay.
    expect(normalizeCard({ ...line, type: "histogram", x: "bounty" }, FIELDS)).toMatchObject({ min: 2, max: 9, format: "decimal" });
    expect("scale" in normalizeCard({ ...line, type: "histogram", x: "bounty" }, FIELDS)!).toBe(false);
    // Series stack a bar: no minimum and no log scale; the legend goes with the series.
    const stacked = normalizeCard(card({ x: "beast", scale: "log", min: 2, color: "region" }), FIELDS)!;
    expect(stacked.color).toBe("region");
    expect("scale" in stacked || "min" in stacked).toBe(false);
    const alone = normalizeCard(card({ legend: "top" }), FIELDS)!;
    expect("legend" in alone).toBe(false);
    // A bar starts at 0 already: *start at zero* is a line's.
    expect("zero" in normalizeCard(card({ type: "line", x: "seen", zero: true }), FIELDS)!).toBe(true);
    expect("zero" in normalizeCard(card({ zero: true }), FIELDS)!).toBe(false);
  });

  it("drops an optional encoding that no longer fits and falls back to a count", () => {
    const next = normalizeCard(card({ type: "bar", x: "beast", y: { op: "value", field: "bounty" }, facet: "region" }), FIELDS);
    expect(next).toEqual({ id: "c", kind: "chart", span: 1, type: "bar", x: "beast", y: { op: "count" } });
  });

  it("answers null when the relation has nothing the type can draw", () => {
    expect(normalizeCard(card({ type: "dot" }), [F("region", "categorical", "dimension", 6)])).toBeNull();
  });
});

describe("measureExpr", () => {
  it("compiles every aggregate to SQL, and a share to a filtered count over the count", () => {
    expect(String(measureExpr({ op: "count" }, []))).toBe("count(*)");
    expect(String(measureExpr({ op: "distinct", field: "beast" }, []))).toBe('count(DISTINCT "beast")');
    expect(String(measureExpr({ op: "avg", field: "bounty" }, []))).toBe('avg("bounty")');
    expect(String(measureExpr({ op: "share", field: "verdict", equals: "hoax" }, []))).toBe(
      `(100 * (count(*) FILTER (WHERE ("verdict" = 'hoax')) / count(*)))`,
    );
  });
});

const NOBEL: JoinGraph = {
  types: ["Award", "Category", "Affiliation", "University"].map((name) => ({ name, table: name, key: "dense_id", columns: [{ name: name === "Award" ? "year" : "name", type: "VARCHAR" }] })),
  edges: [
    { name: "Award_category_Category", label: "category", source: "Award", destination: "Category", table: "Award_category_Category", src: "src", dst: "dst" },
    { name: "Award_affiliation_Affiliation", label: "affiliation", source: "Award", destination: "Affiliation", table: "Award_affiliation_Affiliation", src: "src", dst: "dst" },
    { name: "Affiliation_university_University", label: "university", source: "Affiliation", destination: "University", table: "Affiliation_university_University", src: "src", dst: "dst" },
  ],
};
const resolver = new JoinResolver(NOBEL);
const BY_UNIVERSITY: Relation = {
  root: "Award",
  path: [
    { edge: "Award_affiliation_Affiliation", direction: "out" },
    { edge: "Affiliation_university_University", direction: "out" },
  ],
};
const ON_UNIVERSITY = [F("year", "numeric", "measure", 100, [1901, 2024]), F("affiliation.name", "categorical", "dimension", 40), F("affiliation.university.name", "categorical", "dimension", 30)];
const bars = (extra: Partial<ChartTile> = {}): ChartTile => ({ id: "a", kind: "chart", span: 2, type: "bar", x: "affiliation.university.name", y: { op: "count" }, ...extra });

describe("tileQuery, the one compiler of a tile", () => {
  it("counts what is measured once per group across a hop, a path's step when it names one, and rows on a type alone", () => {
    const across = tileQuery("r", bars(), { fields: ON_UNIVERSITY, relation: BY_UNIVERSITY, resolver });
    expect(String("measure" in across && across.measure)).toBe('count(DISTINCT "dense_id")');
    const path = tileQuery("r", bars({ y: { op: "count", path: "affiliation" } }), { fields: ON_UNIVERSITY, relation: BY_UNIVERSITY, resolver });
    expect(String("measure" in path && path.measure)).toBe('count(DISTINCT "affiliation.dense_id")');
    const alone = tileQuery("Award", { id: "s", kind: "stat", measure: { op: "count" } }, { fields: [], relation: "Award", resolver });
    expect(String("measure" in alone && alone.measure)).toBe("count(*)");
  });

  it("narrows by a condition on the relation as its clause, and crosses one off it in at the step it leaves", () => {
    const tile = bars({ where: [{ field: "affiliation.name", in: ["CERN"] }, { field: "category.name", in: ["Physics"] }] });
    const compiled = tileQuery("r", tile, { fields: ON_UNIVERSITY, relation: BY_UNIVERSITY, resolver });
    if ("missing" in compiled) throw new Error(compiled.missing.join());
    const sql = String(compiled.table);
    expect(sql).toContain(`("affiliation.name" IN ('CERN'))`);
    expect(sql).toContain(`("dense_id" IN (SELECT "dense_id" FROM (SELECT "t0"."dense_id" AS "dense_id", "t0"."year" AS "year", "t1"."dense_id" AS "category.dense_id", "t1"."name" AS "category.name"`);
    expect(sql).toContain(`WHERE ("category.name" IN ('Physics'))`);
    // The rows read what the marks read, grouped by the bar.
    expect(String(compiled.rows)).toContain(`GROUP BY "affiliation.university.name"`);
  });

  it("divides a share by every bar's measure under the filter, and keeps the bars not shown for it", () => {
    const compiled = tileQuery("r", bars({ top: 5, showAs: "percentOfTotal" }), { fields: ON_UNIVERSITY, relation: BY_UNIVERSITY, resolver });
    if ("missing" in compiled) throw new Error(compiled.missing.join());
    expect(String(compiled.measure)).toBe('(count(DISTINCT "dense_id") / sum(count(DISTINCT "dense_id")) OVER ())');
    expect(isAggregateExpression(compiled.measure as ExprNode)).toBeTruthy();
    // The five shown are the chart's domain; the query keeps the rest, the total's.
    expect(String(compiled.table)).toBe("r");
    expect(String(compiled.rows)).toContain("OVER ()");
  });

  it("keeps a bar chart's top bars by its measure, ties by the bar, and refuses a top on any other chart", () => {
    const compiled = tileQuery("r", bars({ top: 5 }), { fields: ON_UNIVERSITY, relation: BY_UNIVERSITY, resolver });
    if ("missing" in compiled) throw new Error(compiled.missing.join());
    expect(String(compiled.table)).toContain(
      `WHERE ("affiliation.university.name" IN (SELECT "affiliation.university.name" FROM "r" GROUP BY "affiliation.university.name" ORDER BY count(DISTINCT "dense_id") DESC, "affiliation.university.name" LIMIT 5))`,
    );
    expect(() => parseDashboard({ filters: [], tiles: [{ ...bars({ top: 5 }), type: "line" }] })).toThrow(/only a bar chart keeps a top/);
  });

  it("says what the relation cannot read: a field it lacks, a path the joins do not have, a step it does not reach", () => {
    const tile = bars({ y: { op: "count", path: "laureate" }, where: [{ field: "category.label", in: ["x"] }], color: "gender" });
    expect(tileQuery("r", tile, { fields: ON_UNIVERSITY, relation: BY_UNIVERSITY, resolver })).toEqual({ missing: ["gender", "laureate", "category.label"] });
  });
});

describe("bucketExpr", () => {
  it("keeps a few-valued number as its own step and bins a time or a wide range", () => {
    expect(bucketExpr(F("hour", "numeric", "measure", 24, [0, 23]))).toBe("hour");
    expect(String(bucketExpr(FIELDS[3]!))).toMatch(/date_trunc|time_bucket/);
    expect(String(bucketExpr(FIELDS[4]!))).toMatch(/FLOOR/i);
  });
});

describe("autoDashboard", () => {
  const spec = autoDashboard(FIELDS);
  const kinds = (kind: string) => spec.tiles.filter((t) => t.kind === kind);

  it("leads the filters with the time and bounds them to six", () => {
    expect(spec.filters.map((f) => f.field)).toEqual(["seen", "region", "beast", "email", "bounty", "leagues"]);
  });

  it("opens with a band of figures: the mean of the first measures, along the time, and no count", () => {
    // The count is the FilterBar readout's, once on the page.
    const stats = spec.tiles.filter((t) => t.kind === "stat");
    expect(stats.map((t) => (t.kind === "stat" ? [t.measure.op, t.measure.field, t.trend] : t.kind))).toEqual([
      ["avg", "bounty", "seen"],
      ["avg", "leagues", "seen"],
    ]);
    expect(spec.tiles.slice(0, stats.length)).toEqual(stats);
  });

  it("draws a timeline, bars, histograms and a fit, ends on the rows, and fills every row of the grid", () => {
    expect(kinds("chart").map((t) => t.kind === "chart" && t.type)).toEqual(["line", "bar", "bar", "histogram", "histogram", "regression"]);
    expect(spec.tiles.at(-1)).toMatchObject({ kind: "table", span: 3 });
    let used = 0;
    for (const t of spec.tiles) if (t.kind !== "stat") used = (used + t.span) % 3;
    expect(used).toBe(0);
    expect(JSON.parse(JSON.stringify(spec))).toEqual(spec);
  });
});

describe("plotRelation", () => {
  // The LDBC case: a vertex relation with a TIMESTAMP and a layout's `x`/`y`. A temporal line is
  // `SELECT time_bucket(…, "creationDate") AS "x", count(*) AS "y" … GROUP BY "x"`, and DuckDB binds
  // that `"x"` to the column, not the alias — "creationDate must appear in the GROUP BY clause".
  const columns = ["dense_id", "creationDate", "x", "y", "browser"];

  it("reads the relation itself when no column is named like a channel", () => {
    expect(plotRelation("comments", { fields: [], columns: ["creationDate", "browser"] }).table).toBe("comments");
  });

  it("projects the channel-named columns away, so a mark's alias can only mean the alias", () => {
    const fields = [F("x", "numeric", "measure", 900), F("creationDate", "temporal", "dimension", 900)];
    const { table: relation, fields: kept } = plotRelation(verbatim('"jobs/7"."Comment"'), { fields, columns });
    expect(kept.map((f) => f.name)).toEqual(["creationDate"]);
    expect(String(relation)).toBe('SELECT "dense_id", "creationDate", "browser" FROM "jobs/7"."Comment"');
    const mark = Query.from({ source: relation }).select({ x: "creationDate", y: count() }).groupby("x");
    expect(String(mark)).toContain('FROM (SELECT "dense_id", "creationDate", "browser" FROM "jobs/7"."Comment") AS "source"');
  });
});

describe("parseDashboard and parseDashboards", () => {
  const spec = autoDashboard(FIELDS);

  it("reads a current spec as itself, through JSON both ways", () => {
    expect(parseDashboard(JSON.parse(JSON.stringify(spec)))).toEqual(spec);
    const saved = { byRelation: { Person: spec } };
    expect(parseDashboards(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  it("reads nothing stored as no dashboards", () => {
    expect(parseDashboards(null)).toEqual({ byRelation: {} });
    expect(parseDashboards(undefined)).toEqual({ byRelation: {} });
  });

  it("refuses what an earlier release saved, whole, rather than reading part of it", () => {
    expect(() => parseDashboard({ version: 2, ...spec })).toThrow(/not a dashboard spec/);
    expect(() => parseDashboards({ version: 2, byRelation: {} })).toThrow(/not a dashboards document/);
    expect(() => parseDashboards({ version: 1, byType: {} })).toThrow(/not a dashboards document/);
  });

  it("names the relation and the field that is wrong", () => {
    const bad = { ...spec, tiles: [{ id: "a", kind: "chart", span: 4, type: "bar", x: "region", y: { op: "count" } }] };
    expect(() => parseDashboards({ byRelation: { Person: bad } })).toThrow(/at byRelation\.Person\.tiles\.0\.span/);
    expect(() => parseDashboard({ ...spec, tiles: [{ id: "a", kind: "map", span: 1 }] })).toThrow(/at tiles\.0\.kind/);
  });

  it("keeps a figure's unit, of at most twelve characters, and gives a chart or a table none", () => {
    const stat = { id: "s", kind: "stat", measure: { op: "avg", field: "age" }, unit: "years" };
    expect(parseDashboard({ filters: [], tiles: [stat] }).tiles).toEqual([stat]);
    expect(() => parseDashboard({ filters: [], tiles: [{ ...stat, unit: "" }] })).toThrow(/unit/);
    expect(() => parseDashboard({ filters: [], tiles: [{ ...stat, unit: "x".repeat(13) }] })).toThrow(/unit/);
    expect(() => parseDashboard({ filters: [], tiles: [{ ...card({}), unit: "€" }] })).toThrow(/unit/);
    expect(() => parseDashboard({ filters: [], tiles: [{ id: "t", kind: "table", span: 3, columns: [], unit: "€" }] })).toThrow(/unit/);
  });

  it("keeps a chart's axis titles, free text of at most forty characters, on any chart", () => {
    const bar = { ...card({}), xTitle: "Airports", yTitle: "IATA code" };
    const histogram = { ...card({ id: "h", type: "histogram", x: "age" }), xTitle: "Age (years)" };
    expect(parseDashboard({ filters: [], tiles: [bar, histogram] }).tiles).toEqual([bar, histogram]);
    expect(() => parseDashboard({ filters: [], tiles: [{ ...bar, xTitle: "" }] })).toThrow(/xTitle/);
    expect(() => parseDashboard({ filters: [], tiles: [{ ...bar, yTitle: "x".repeat(41) }] })).toThrow(/yTitle/);
  });

  it("keeps a figure's switches for the rows it reads and leaves out, and gives a chart none", () => {
    const stat = { id: "s", kind: "stat", measure: { op: "avg", field: "age" }, showBase: true, showExcluded: false };
    expect(parseDashboard({ filters: [], tiles: [stat] }).tiles).toEqual([stat]);
    expect(() => parseDashboard({ filters: [], tiles: [{ ...stat, showBase: "yes" }] })).toThrow(/showBase/);
    expect(() => parseDashboard({ filters: [], tiles: [{ ...card({}), showBase: true }] })).toThrow(/showBase/);
  });

  it("keeps a bar chart's order, and refuses it on any other chart", () => {
    const bars = card({ type: "bar", sort: { by: "value", dir: "asc" } });
    expect(parseDashboard({ filters: [], tiles: [bars] }).tiles).toEqual([bars]);
    expect(() => parseDashboard({ filters: [], tiles: [{ ...bars, sort: { by: "size", dir: "asc" } }] })).toThrow(/sort/);
    expect(() => parseDashboard({ filters: [], tiles: [{ ...bars, type: "line", x: "seen" }] })).toThrow(/order/);
  });

  it("keeps a chart's number format, scale, range, zero and legend", () => {
    const line = card({ type: "line", x: "seen", format: "decimal", scale: "log", min: 1, max: 900 });
    const dots = card({ type: "dot", x: "bounty", y: { op: "value", field: "leagues" }, zero: true });
    const series = card({ color: "beast", legend: "right", format: "percent", max: 1 });
    expect(parseDashboard({ filters: [], tiles: [line, dots, series] }).tiles).toEqual([line, dots, series]);
    expect(() => parseDashboard({ filters: [], tiles: [{ ...line, format: "money" }] })).toThrow(/format/);
    expect(() => parseDashboard({ filters: [], tiles: [{ ...series, legend: "left" }] })).toThrow(/legend/);
  });

  it("shows a share of the total on a bar chart of a count or a sum only", () => {
    const share = card({ showAs: "percentOfTotal" });
    expect(parseDashboard({ filters: [], tiles: [share, { ...share, id: "s", y: { op: "sum", field: "bounty" } }] }).tiles).toHaveLength(2);
    const refused = (patch: Partial<ChartTile>, why: RegExp) =>
      expect(() => parseDashboard({ filters: [], tiles: [{ ...share, ...patch }] })).toThrow(why);
    refused({ y: { op: "avg", field: "bounty" } }, /count or a sum/);
    refused({ type: "line", x: "seen" }, /count or a sum/);
    refused({ scale: "log" }, /share has no log scale/);
    expect("showAs" in normalizeCard({ ...share, type: "line" }, FIELDS)!).toBe(false);
    expect("showAs" in normalizeCard({ ...share, y: { op: "avg", field: "bounty" } }, FIELDS)!).toBe(false);
  });

  it("refuses an axis its type or its series cannot draw", () => {
    const refused = (patch: Partial<ChartTile>, why: RegExp) =>
      expect(() => parseDashboard({ filters: [], tiles: [card(patch)] })).toThrow(why);
    refused({ min: 5, max: 5 }, /below its maximum/);
    refused({ type: "histogram", x: "bounty", scale: "log" }, /no log scale/);
    refused({ color: "beast", scale: "log" }, /no log scale/);
    refused({ color: "beast", min: 2 }, /starts at 0/);
    refused({ type: "line", x: "seen", scale: "log", min: 0 }, /above 0/);
    refused({ zero: true }, /start at zero/);
    refused({ type: "line", x: "seen", zero: true, min: 2 }, /start at zero/);
    refused({ legend: "top" }, /legend/);
    // A bar alone takes a log scale and a minimum: it starts from there.
    expect(parseDashboard({ filters: [], tiles: [card({ scale: "log", min: 10 })] }).tiles).toHaveLength(1);
  });

  it("refuses a width on a figure: the band gives it its width", () => {
    expect(() => parseDashboard({ filters: [], tiles: [{ id: "a", kind: "stat", span: 1, measure: { op: "count" } }] })).toThrow(/span/);
  });

  it("coerces, defaults and drops nothing", () => {
    expect(() => parseDashboard({ filters: [], tiles: [{ id: "a", kind: "table", span: "3", columns: [] }] })).toThrow(/span/);
    expect(() => parseDashboard({ filters: [] })).toThrow(/tiles/);
    expect(() => parseDashboard({ ...spec, tiles: [{ id: "a", kind: "table", span: 3, columns: [], extra: true }] })).toThrow(/extra/);
  });

  it("refuses a measure that cannot be drawn whatever the relation: a sum of nothing, a share of no value", () => {
    const stat = (measure: object) => ({ filters: [], tiles: [{ id: "a", kind: "stat", measure }] });
    expect(parseDashboard(stat({ op: "count" })).tiles).toHaveLength(1);
    expect(() => parseDashboard(stat({ op: "sum" }))).toThrow(/at tiles\.0\.measure: every measure but count names a field/);
    expect(() => parseDashboard(stat({ op: "share", field: "verdict" }))).toThrow(/a share names the value it measures/);
  });
});
