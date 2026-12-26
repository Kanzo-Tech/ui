import type { Property } from "@kanzo-tech/graphar";
import { column, literal, sql, type ExprNode } from "@kanzo-tech/mosaic";

/**
 * **A year is a time.** RDF's `xsd:gYear` has no GraphAr type: graphar-rdf keeps it as its lexical
 * form, a `string`, and the mapping's datatype says what it is (graphar's `term.rs`, *A year is
 * text*). A graph read as RDF (`rdf(graph)`) carries that datatype on each property, and a host that
 * hands the root that graph gets its years back as times: offered to the Timeline, and read in every
 * type's rows as the year's integer (`typeRows`), which is how a chart counts a year (`ChartTimeline`)
 * and how the canvas binds the Timeline's brush.
 *
 * Until keasy read its graphs through graphar (keasy #200) the mapping reached the root by another
 * road, and the Nobel prizes' year played on the timeline; this is that road on graphar's terms.
 * *What would reverse it:* a year type in GraphAr, which graphar-rdf would store as a number.
 */
export const XSD_GYEAR = "http://www.w3.org/2001/XMLSchema#gYear";

/** Whether a property holds years: its RDF datatype, when the graph it came from was read as RDF. */
export const isYear = (property: Property): boolean => (property as Property & { readonly datatype?: string }).datatype === XSD_GYEAR;

/**
 * A year column as its integer: the leading sign and digits of its text (`-2100`, `0999Z`), else
 * null. Read through `VARCHAR`, so a graph written before graphar kept a year as text, which stored
 * it as a date (`1901-01-01`) or a number, gives the same year and does not fail to bind.
 */
export const yearOf = (name: string): ExprNode =>
  sql`TRY_CAST(regexp_extract(CAST(${column(name)} AS VARCHAR), ${literal("^-?[0-9]+")}) AS INTEGER)`;
