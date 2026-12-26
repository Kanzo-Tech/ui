import { literal, Query, sql } from "@kanzo-tech/mosaic";
import { describe, expect, it } from "vitest";
import { attach } from "../../test/corpus";
import { placed, typeRows, verticesOf } from "./source";
import { isYear, XSD_GYEAR, yearOf } from "./years";

describe("a year, which GraphAr keeps as text", () => {
  it("reads as its integer, whatever lexical form xsd:gYear gave it", async () => {
    const { coordinator } = await attach();
    const read = async (value: unknown) => {
      const rows = (await coordinator.query(Query.from(Query.select({ y: literal(value) })).select({ v: yearOf("y") }), { type: "json" })) as Iterable<{ v: number | null }>;
      return Array.from(rows, (r) => r.v)[0];
    };
    expect(await read("1901")).toBe(1901);
    expect(await read("-2100")).toBe(-2100);
    expect(await read("0999Z")).toBe(999);
    expect(await read("not a year")).toBeNull();
    // A graph written before graphar kept a year as text: a date or a number, the same year.
    expect(await read(new Date(Date.UTC(1901, 0, 1)))).toBe(1901);
    expect(await read(1901)).toBe(1901);
  });

  it("is told by the datatype a graph read as RDF carries, and the union reads it as a number", async () => {
    const { graph } = await attach();
    expect(graph.vertexTypes.flatMap((t) => t.properties).some(isYear)).toBe(false);
    // The Person type's name declared a year, as `rdf(graph)` would carry it.
    const typed = {
      ...graph,
      vertexTypes: graph.vertexTypes.map((t) => (t.type === "Person" ? { ...t, properties: t.properties.map((p) => (p.name === "name" ? { ...p, datatype: XSD_GYEAR } : p)) } : t)),
    };
    expect(typed.vertexTypes[0]!.properties.filter(isYear).map((p) => p.name)).toEqual(["name"]);
    // A column a year in one type and text in another is no column of the union.
    const columns = (g: typeof graph) => String(verticesOf(g).table).split(/ FROM /)[0];
    expect(columns(typed)).not.toMatch(/"name"/);
    expect(columns(graph)).toMatch(/"name"/);
    // Declared a year in every type, it is one column, read as the year's integer.
    const everywhere = { ...graph, vertexTypes: graph.vertexTypes.map((t) => ({ ...t, properties: t.properties.map((p) => (p.name === "name" ? { ...p, datatype: XSD_GYEAR } : p)) })) };
    expect(columns(everywhere)).toMatch(/"name"/);
    expect(String(verticesOf(everywhere).table)).toMatch(/TRY_CAST\(regexp_extract\(CAST\("name" AS VARCHAR\)/);
  });

  it("is its integer in every type's rows, so the canvas binds the Timeline's numeric brush", async () => {
    const { coordinator, graph } = await attach();
    const typed = { ...graph, vertexTypes: graph.vertexTypes.map((t) => ({ ...t, properties: t.properties.map((p) => (p.name === "name" ? { ...p, datatype: XSD_GYEAR } : p)) })) };
    // What the canvas asks for its kept ids: each type's rows under the brush's clause, as numbers.
    const kept = Query.select({ n: sql`count(*)` })
      .from(typeRows(placed(typed)[0]!))
      .where(sql`"name" BETWEEN 2013.03 AND 2015.14`);
    await expect(coordinator.query(kept, { type: "json" })).resolves.toBeDefined();
  });
});
