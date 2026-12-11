import type { DataType, Property, Stats } from "@kanzo-tech/graphar";
import { renderHook } from "@testing-library/react";
import type { Coordinator } from "@uwdata/mosaic-core";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { engineOver } from "../../test/engine";
import { graphOf } from "../../test/graph";
import { fieldStats, patternColumns, useFieldStats, type FieldColumn } from "./field-stats.js";
import { MosaicProvider } from "./mosaic-provider.js";

const exact = (distinct: number, more: Partial<Stats> = {}): Stats => ({ nulls: 0, distinct: { exact: distinct }, ...more });
const column = (name: string, dataType: DataType, more: Partial<Property> = {}): FieldColumn => ({
  name,
  property: { name, dataType, type: "", primary: false, nullable: true, list: false, ...more },
});

describe("fieldStats", () => {
  it("reads a kind from the data type's family, and a role from what the graph says and nothing else", () => {
    const fields = fieldStats([
      column("p.email", "string", { primary: true }),
      column("p.country", "string", { stats: exact(951) }),
      column("p.user_id", "int64", { stats: exact(1000, { min: "1", max: "1000" }) }),
      column("p.age", "int32", { stats: exact(80, { min: "18", max: "97" }) }),
      column("p.seen", "timestamp", { stats: exact(900, { min: "2024-01-01 00:00:00", max: "2024-12-31 00:00:00" }) }),
      column("p.active", "bool"),
    ]);
    expect(fields.map((f) => [f.name, f.kind, f.dataType, f.role])).toEqual([
      ["p.email", "categorical", "string", "identifier"],
      // Neither a name nor a count makes an identifier: 951 countries are a dimension, an id a measure.
      ["p.country", "categorical", "string", "dimension"],
      ["p.user_id", "numeric", "int64", "measure"],
      ["p.age", "numeric", "int32", "measure"],
      ["p.seen", "temporal", "timestamp", "dimension"],
      ["p.active", "categorical", "bool", "dimension"],
    ]);
    expect(fields.find((f) => f.name === "p.age")).toMatchObject({ min: 18, max: 97, distinct: 80 });
    expect(fields.find((f) => f.name === "p.seen")?.min).toBe(Date.parse("2024-01-01T00:00:00"));
  });

  it("reads a year as a time, whatever the engine stores it as, its extent from the year's first instant", () => {
    const [year] = fieldStats([column("l.born", "year", { type: "INTEGER", stats: exact(120, { min: "33", max: "2001" }) })]);
    expect(year).toMatchObject({ kind: "temporal", dataType: "year", min: new Date(0).setUTCFullYear(33, 0, 1), max: Date.UTC(2001, 0, 1) });
  });

  it("counts the least distinct values the chunks allow where they only bound it, and none where they say nothing", () => {
    const fields = fieldStats([
      column("p.city", "string", { stats: { distinct: { atLeast: 40, atMost: 90 } } }),
      column("p.name", "string"),
    ]);
    expect(fields.map((f) => [f.name, f.distinct])).toEqual([
      ["p.city", 40],
      ["p.name", 0],
    ]);
  });

  it("drops what no chart can draw and what the host excludes", () => {
    const fields = fieldStats(
      [column("tags", "string", { list: true }), column("label", "langString"), column("blob", "unknown"), column("x", "float"), column("name", "string")],
      { exclude: ["x"] },
    );
    expect(fields.map((f) => f.name)).toEqual(["name"]);
  });

  it("reads a zoned extent", () => {
    const [tz] = fieldStats([column("tz", "timestamp", { stats: exact(366, { min: "2024-01-01 02:00:00.5+02", max: "2024-12-31 00:00:00+00" }) })]);
    expect(tz).toMatchObject({ min: Date.parse("2024-01-01T00:00:00.5Z"), max: Date.parse("2024-12-31T00:00:00Z") });
  });
});

const people = graphOf(
  [
    {
      type: "Person",
      count: 10,
      properties: [
        { name: "email", dataType: "string", primary: true, stats: exact(10) },
        { name: "team", dataType: "int32", stats: exact(4, { min: "1", max: "4" }) },
        { name: "nickname", dataType: "string", list: true },
      ],
    },
    { type: "Team", count: 4, properties: [{ name: "name", dataType: "string", stats: exact(4) }] },
  ],
  [{ edgeType: "memberOf", srcType: "Person", dstType: "Team", count: 10 }],
);

describe("patternColumns", () => {
  it("reads a column per named vertex for its index, then every property of every named element as variable.property", () => {
    const { columns, described } = patternColumns(people, [
      { as: "p", type: "Person" },
      { edge: "memberOf" },
      { as: "t", type: "Team" },
    ]);
    expect(columns).toEqual(["p", "t", "p.email", "p.team", "p.nickname", "t.name"]);
    expect(described.map((c) => [c.name, c.property.dataType, c.property.primary])).toEqual([
      ["p.email", "string", true],
      ["p.team", "int32", false],
      ["p.nickname", "string", false],
      ["t.name", "string", false],
    ]);
  });

  it("reads nothing of an element the pattern leaves unnamed", () => {
    const { columns } = patternColumns(people, [{ as: "p", type: "Person" }, { edge: "memberOf" }, { type: "Team" }]);
    expect(columns).toEqual(["p", "p.email", "p.team", "p.nickname"]);
  });
});

/** A coordinator that fails the test if it is ever asked: the fields are the graph's description. */
const silent = { query: vi.fn(() => Promise.reject(new Error("a field is never read"))), cancel: () => {} } as unknown as Coordinator;

const host =
  (graph = people) =>
  ({ children }: { children: ReactNode }) => (
    <MosaicProvider engine={engineOver(silent)} graph={graph}>
      {children}
    </MosaicProvider>
  );

describe("useFieldStats", () => {
  it("answers a pattern's fields from the graph's description, reading nothing", () => {
    const { result } = renderHook(() => useFieldStats([{ as: "p", type: "Person" }, { edge: "memberOf" }, { as: "t", type: "Team" }]), {
      wrapper: host(),
    });
    expect(result.current.fields.map((f) => [f.name, f.kind, f.role, f.distinct])).toEqual([
      ["p.email", "categorical", "identifier", 10],
      ["p.team", "numeric", "measure", 4],
      ["t.name", "categorical", "dimension", 4],
    ]);
    expect(result.current.columns).toEqual(["p", "t", "p.email", "p.team", "p.nickname", "t.name"]);
    expect(silent.query).not.toHaveBeenCalled();
  });

  it("hides what the host excludes, and keeps it among the columns", () => {
    const { result } = renderHook(() => useFieldStats([{ as: "p", type: "Person" }], { exclude: ["p.team"] }), { wrapper: host() });
    expect(result.current.fields.map((f) => f.name)).toEqual(["p.email"]);
    expect(result.current.columns).toContain("p.team");
  });

  it("throws where the page has no graph", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const bare = ({ children }: { children: ReactNode }) => <MosaicProvider engine={engineOver(silent)}>{children}</MosaicProvider>;
    expect(() => renderHook(() => useFieldStats([{ as: "p", type: "Person" }]), { wrapper: bare })).toThrow(/the page has none/);
  });
});
