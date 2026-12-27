import type { Property } from "@kanzo-tech/graphar";

/**
 * **A year is a time.** RDF's `xsd:gYear` has no GraphAr type: graphar-rdf keeps it as its lexical
 * form, and `rdf(graph)` reads it back as the year's number (`BIGINT`, graphar's `asYear`) with the
 * mapping's datatype on the property. So a year is told by that datatype and offered to the
 * Timeline, and nothing in this package converts one: the number is graphar's. A graph not read as
 * RDF carries no datatype, and its years are whatever its columns are.
 *
 * Rejected: reading the year out of the text here (`yearOf`, 0.60), which made every reader of a
 * type carry the cast. *What would reverse it:* a host whose graphs reach the root with years as
 * text and no `rdf(graph)` to read them.
 */
export const XSD_GYEAR = "http://www.w3.org/2001/XMLSchema#gYear";

/** Whether a property holds years: its RDF datatype, when the graph it came from was read as RDF. */
export const isYear = (property: Property): boolean => (property as Property & { readonly datatype?: string }).datatype === XSD_GYEAR;
