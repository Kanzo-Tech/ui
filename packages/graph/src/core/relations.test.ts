import { describe, expect, it } from "vitest";
import { attach } from "../../test/corpus";
import { readRelated, readRelations } from "./relations";

describe("a vertex's relations", () => {
  it("are counted per edge type and end in one statement, the one vertex across a relation named", async () => {
    const { engine, graph, sent } = await attach();
    const before = sent.length;
    const relations = await readRelations(engine, graph, 6, "name");
    // The count, then the two people's titles and the place's: one statement per type.
    expect(sent.length - before).toBe(3);
    expect(relations.map((r) => [r.edge.edgeType, r.out, r.type, r.count, r.one])).toEqual([
      ["knows", true, "Person", 1, { vertex: 7, text: "Person 7" }],
      ["knows", false, "Person", 1, { vertex: 5, text: "Person 5" }],
      ["livesIn", true, "Place", 1, { vertex: 10, text: "Place 0" }],
    ]);
  });

  it("counts the many across one, and reads them only when asked; a vertex with no title is its IRI's local name", async () => {
    const { engine, graph } = await attach();
    const place = await readRelations(engine, graph, 10, undefined);
    expect(place.map((r) => [r.edge.edgeType, r.type, r.count, r.one])).toEqual([["livesIn", "Person", 2, null]]);
    expect(await readRelated(engine, graph, 10, place[0]!)).toEqual([0, 6]);
    const person = await readRelations(engine, graph, 0, undefined);
    expect(person.find((r) => r.type === "Tag")?.one).toEqual({ vertex: 16, text: "0" });
  });
});
