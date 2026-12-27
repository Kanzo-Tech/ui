import { Query, sql } from "@kanzo-tech/mosaic";
import { describe, expect, it } from "vitest";
import { attach } from "../../test/corpus";
import { placed, typeRows, verticesOf } from "./source";
import { isYear, XSD_GYEAR } from "./years";

describe("a year, which graphar reads back as a number", () => {
  /** The corpus with every type's `name` a year, as `rdf(graph)` gives it: a `BIGINT` in the type's table, and the datatype on the property. */
  const asYears = (graph: Awaited<ReturnType<typeof attach>>["graph"]) => ({
    ...graph,
    vertexTypes: graph.vertexTypes.map((t) => ({
      ...t,
      table: `(SELECT * REPLACE (CAST(2014 AS BIGINT) AS "name") FROM ${t.table})`,
      properties: t.properties.map((p) => (p.name === "name" ? { ...p, type: "BIGINT", dataType: "int64" as const, datatype: XSD_GYEAR } : p)),
    })),
  });

  it("is told by the datatype a graph read as RDF carries", async () => {
    const { graph } = await attach();
    expect(graph.vertexTypes.flatMap((t) => t.properties).some(isYear)).toBe(false);
    expect(asYears(graph).vertexTypes[0]!.properties.filter(isYear).map((p) => p.name)).toEqual(["name"]);
  });

  it("is read as the table holds it, so the canvas binds the Timeline's numeric brush with no cast", async () => {
    const { coordinator, graph } = await attach();
    const typed = asYears(graph);
    expect(String(typeRows(placed(typed)[0]!))).not.toMatch(/CAST\("name"/);
    // What the canvas asks for its kept ids: each type's rows under the brush's clause.
    const kept = Query.select({ n: sql`count(*)::INTEGER` })
      .from(typeRows(placed(typed)[0]!))
      .where(sql`"name" BETWEEN 2013.03 AND 2015.14`);
    const rows = Array.from((await coordinator.query(kept, { type: "json" })) as Iterable<{ n: number }>);
    expect(rows[0]!.n).toBe(placed(typed)[0]!.type.count);
    // A year in every type is one column of the union.
    expect(String(verticesOf(typed).table).split(/ FROM /)[0]).toMatch(/"name"/);
  });
});
