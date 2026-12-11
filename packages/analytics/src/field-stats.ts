"use client";

import { type Graph, type Numeric, type Pattern, type Property, type Stats, type Temporal, isNumeric, isTemporal } from "@kanzo-tech/graphar";
import { patternProperties } from "@kanzo-tech/mosaic";
import { useMemo } from "react";
import { useMosaic } from "./mosaic-provider.js";

/**
 * **What a pattern's columns can do in a dashboard**, from what the graph says of them — never from a
 * column's name or a threshold (`/docs/design/fields`).
 *
 * What a column is comes from its property, as the `Graph` describes it: its GraphAr data type and
 * whether it is its type's primary key. What it holds comes from the property's `stats`, which the
 * chunks' Parquet `Statistics` state — the nulls, the extent and the distinct count. Nothing is
 * read: a property the statistics say nothing of is a field with no count and no extent.
 *
 * The engine's type is never read. A list, a text with its language and a type the graph does not
 * define are no field: no chart draws them.
 */

/** What an axis can do with a field: bin a range, draw a time axis, or group by value. */
export type FieldKind = "numeric" | "temporal" | "categorical";

/**
 * The part a field plays by default. A `dimension` is something to group or filter by, a `measure`
 * something to aggregate, and an `identifier` names a row: its type's primary key. Identifiers are
 * searched, never grouped.
 */
export type FieldRole = "dimension" | "measure" | "identifier";

interface FieldBase {
  /** `variable.property`: `u.name`. */
  name: string;
  role: FieldRole;
  /**
   * Its distinct values, as the statistics bound them: the exact count, or the least the chunks allow
   * where they only bound it; 0 where they say nothing.
   */
  distinct: number;
  /** The extent of a numeric or temporal field — a temporal one in epoch milliseconds. */
  min?: number;
  max?: number;
}

/**
 * **A field, by what it holds**: its kind and its GraphAr data type agree, so narrowing one narrows
 * the other — a `temporal` field's `dataType` is a {@link Temporal}, which a time axis switches on.
 */
export type FieldStat =
  | (FieldBase & { kind: "numeric"; dataType: Numeric })
  | (FieldBase & { kind: "temporal"; dataType: Temporal })
  | (FieldBase & { kind: "categorical"; dataType: "string" | "bool" });

export interface FieldStatsOptions {
  /** Columns that are the host's bookkeeping rather than data: a key, a layout's coordinates. */
  exclude?: readonly string[];
}

/** A column as `fieldStats` reads it: its name in the relation, and the property it is. */
export interface FieldColumn {
  readonly name: string;
  readonly property: Property;
}

/**
 * **A pattern's columns, described** — what `relationOver` reads: a column per named vertex holding
 * its index, which is no field, then one per property of every named element, `variable.property`,
 * as the `Graph` describes the property.
 */
export function patternColumns(graph: Graph, pattern: Pattern): { columns: string[]; described: FieldColumn[] } {
  const named = pattern.filter((element) => element.as !== undefined);
  const vertices = named.flatMap((element) => ("type" in element ? [element.as!] : []));
  const described = patternProperties(graph, pattern);
  return { columns: [...vertices, ...described.map((c) => c.name)], described };
}

/**
 * A property as a field, by its data type's family: numbers are numeric, times temporal, and a
 * `string` or a `bool` categorical. Anything else — a list, a text with its language, a type the
 * graph does not define — is no field.
 */
function fieldOf(name: string, property: Property): FieldStat | null {
  if (property.list) return null;
  const base = (kind: FieldKind, bound: Bound | null): FieldBase => ({
    name,
    role: roleOf(property, kind),
    distinct: distinctOf(property.stats),
    ...extentOf(bound, property.stats),
  });
  if (isNumeric(property)) return { ...base("numeric", number), kind: "numeric", dataType: property.dataType };
  if (isTemporal(property)) return { ...base("temporal", property.dataType === "year" ? year : instant), kind: "temporal", dataType: property.dataType };
  if (property.dataType === "string" || property.dataType === "bool") return { ...base("categorical", null), kind: "categorical", dataType: property.dataType };
  return null;
}

function roleOf(property: Property, kind: FieldKind): FieldRole {
  if (property.primary) return "identifier";
  return kind === "numeric" ? "measure" : "dimension";
}

/** A bound's text as a number: a number's value, a time's epoch milliseconds. */
type Bound = (text: string) => number;

const number: Bound = Number;
/** A year's bound is its number; its extent is the instant it begins, in UTC. */
const year: Bound = (text) => new Date(0).setUTCFullYear(Number(text), 0, 1);
// DuckDB prints a whole-hour offset as `+02`, which `Date.parse` rejects without its minutes.
const instant: Bound = (text) => Date.parse(text.replace(" ", "T").replace(/(:\d{2}(?:\.\d+)?[+-]\d{2})$/, "$1:00"));

/** Both ends of the extent the statistics bound, or none. */
function extentOf(bound: Bound | null, stats: Stats | undefined): { min?: number; max?: number } {
  if (bound === null || stats?.min === undefined || stats.max === undefined) return {};
  const [min, max] = [bound(stats.min), bound(stats.max)];
  return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : {};
}

/** The distinct count the statistics state, or the least they allow. */
const distinctOf = (stats: Stats | undefined) => (stats?.distinct === undefined ? 0 : "exact" in stats.distinct ? stats.distinct.exact : stats.distinct.atLeast);

/**
 * **Fields from columns' descriptions**: a field's kind is its type's; it is an identifier when it is
 * its type's primary key, and otherwise a number is a measure and the rest a dimension. Nothing is
 * queried and nothing is guessed.
 */
export function fieldStats(described: readonly FieldColumn[], options: FieldStatsOptions = {}): FieldStat[] {
  const hidden = new Set(options.exclude);
  return described.flatMap(({ name, property }) => {
    const field = hidden.has(name) ? null : fieldOf(name, property);
    return field ? [field] : [];
  });
}

export interface FieldStats {
  fields: FieldStat[];
  /** Every column of the relation, fields or not, in its own order. */
  columns: string[];
}

/**
 * **A pattern's fields**, over the page's graph — what `Dashboard` reads. Nothing is read: the
 * descriptions and the counts are the `Graph`'s. Throws where the page has no graph.
 */
export function useFieldStats(pattern: Pattern, options?: FieldStatsOptions): FieldStats {
  const { graph } = useMosaic();
  const exclude = (options?.exclude ?? []).join("\u0000");
  const key = JSON.stringify(pattern);
  return useMemo(() => {
    if (!graph) throw new Error("a pattern's fields are its graph's, and the page has none");
    const { columns, described } = patternColumns(graph, pattern);
    return { fields: fieldStats(described, { exclude: exclude ? exclude.split("\u0000") : [] }), columns };
    // `key` stands in for the identity of `pattern`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, key, exclude]);
}
