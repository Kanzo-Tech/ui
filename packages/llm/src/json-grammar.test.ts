import { describe, expect, it } from "vitest";
import { jsonGrammar, patternGrammar } from "./json-grammar";

/**
 * The grammar as a regular expression, its rules inlined: what a schema compiles to never refers to
 * itself (a schema here is a tree), so it is regular. This reads the EBNF the way XGrammar does for
 * the parts written here — literals, classes, groups, `| * + ?` — and cannot prove XGrammar's parser
 * reads it the same; that was checked once against XGrammar 0.1.27, the version WebLLM 0.2.86 bundles.
 */
function matcher(ebnf: string): RegExp {
  const rules = new Map(ebnf.split("\n").map((line) => line.split(" ::= ") as [string, string]));
  const expand = (body: string): string => {
    let out = "";
    for (let i = 0; i < body.length; ) {
      const c = body[i]!;
      if (c === '"') {
        let text = "";
        for (i++; body[i] !== '"'; i++) text += body[i] === "\\" ? { n: "\n", '"': '"', "\\": "\\" }[body[++i]!] : body[i];
        i++;
        out += text.replace(/[.*+?^${}()|[\]\\\n]/g, (m) => (m === "\n" ? "\\n" : `\\${m}`));
      } else if (c === "[") {
        const end = body.indexOf("]", i + 2);
        out += body.slice(i, end + 1);
        i = end + 1;
      } else if (/[A-Za-z]/.test(c)) {
        const name = /^[A-Za-z0-9_]+/.exec(body.slice(i))![0];
        out += `(?:${expand(rules.get(name)!)})`;
        i += name.length;
      } else {
        out += c === "(" ? "(?:" : c === " " ? "" : c;
        i++;
      }
    }
    return out;
  };
  return new RegExp(`^(?:${expand(rules.get("root")!)})$`);
}

const holds = (schema: Parameters<typeof jsonGrammar>[0], value: unknown) => matcher(jsonGrammar(schema)).test(JSON.stringify(value, null, 2));

const FIELD = "^[a-z][A-Za-z0-9]*\\.(name|share)$";
const SPEC = {
  type: "object",
  properties: {
    match: {
      type: "array",
      minItems: 1,
      items: {
        anyOf: [
          { type: "object", properties: { as: { type: "string", pattern: "^[a-z][A-Za-z0-9]*$" }, type: { type: "string", enum: ["University", "Country"] } }, required: ["as", "type"], additionalProperties: false },
          { type: "object", properties: { edge: { type: "string", enum: ["in"] }, direction: { type: "string", enum: ["out", "in"] } }, required: ["edge", "direction"], additionalProperties: false },
        ],
      },
    },
    where: { type: "array", items: { type: "object", properties: { field: { type: "string", pattern: FIELD }, in: { type: "array", items: { type: ["string", "number", "boolean"] }, minItems: 1 } }, required: ["field", "in"] } },
    top: { type: "integer", minimum: 1, maximum: 50, description: "Keep these many." },
  },
  required: ["match"],
  additionalProperties: false,
} as const;

describe("jsonGrammar", () => {
  it("holds a value to the layout JSON.stringify(value, null, 2) writes, and to nothing else", () => {
    const value = { match: [{ as: "university", type: "University" }, { edge: "in", direction: "out" }, { as: "country", type: "Country" }], where: [{ field: "country.name", in: ["Spain", 3, true] }], top: 10 };
    const grammar = matcher(jsonGrammar(SPEC));
    expect(grammar.test(JSON.stringify(value, null, 2))).toBe(true);
    // The whitespace WebLLM's json_object lets a model write without end, and the compact layout.
    expect(grammar.test(JSON.stringify(value, null, 2).replace("{\n", "{\n\n\n"))).toBe(false);
    expect(grammar.test(JSON.stringify(value))).toBe(false);
  });

  it("holds the schema: its enums, its patterns, its required members and no others, in their order", () => {
    const ok = { match: [{ as: "u", type: "University" }] };
    expect(holds(SPEC, ok)).toBe(true);
    expect(holds(SPEC, { match: [{ as: "u", type: "Person" }] })).toBe(false);
    expect(holds(SPEC, { match: [{ as: "U", type: "University" }] })).toBe(false);
    expect(holds(SPEC, { ...ok, where: [{ field: "u.age", in: [1] }] })).toBe(false);
    expect(holds(SPEC, { where: [], ...ok })).toBe(false);
    expect(holds(SPEC, { ...ok, extra: 1 })).toBe(false);
    expect(holds(SPEC, {})).toBe(false);
    expect(holds(SPEC, { match: [] })).toBe(false);
  });

  it("writes an optional member or leaves it out, and an empty object or array as {} and []", () => {
    const loose = { type: "object", properties: { a: { type: "integer" }, b: { type: "array", items: { type: "null" } } } } as const;
    for (const value of [{}, { a: -3 }, { b: [] }, { a: 0, b: [null, null] }]) expect(holds(loose, value)).toBe(true);
    expect(holds(loose, { b: [], a: 1 })).toBe(false);
    expect(holds(loose, { a: 1.5 })).toBe(false);
  });

  it("counts an array's items between its minItems and maxItems", () => {
    const pair = { type: "array", items: { type: "boolean" }, minItems: 1, maxItems: 2 } as const;
    expect([[], [true], [true, false], [true, false, true]].map((v) => holds(pair, v))).toEqual([false, true, true, false]);
  });

  it("refuses, by name and place, a keyword it cannot hold rather than read it as something else", () => {
    expect(() => jsonGrammar({ type: "object", properties: { a: { $ref: "#/x" } } })).toThrow(/at \/properties\/a: the keyword \$ref/);
    expect(() => jsonGrammar({ type: "object", additionalProperties: true })).toThrow(/must list its members/);
    expect(() => jsonGrammar({ type: "string", pattern: "[a-z]+" })).toThrow(/not anchored/);
    expect(() => jsonGrammar({ type: "string", enum: [] })).toThrow(/an empty enum/);
    expect(() => jsonGrammar({ anyOf: [] })).toThrow(/an empty anyOf/);
  });
});

describe("patternGrammar", () => {
  it("reads literals, escapes, classes, groups and quantifiers", () => {
    expect(patternGrammar(FIELD, "")).toBe('[a-z] [A-Za-z0-9]* "." ("name" | "share")');
  });

  it("refuses what it does not read, and a character JSON would escape", () => {
    expect(() => patternGrammar("^a{2}$", "")).toThrow(/uses \{/);
    expect(() => patternGrammar("^[^a]$", "")).toThrow(/negated class/);
    expect(() => patternGrammar('^"$', "")).toThrow(/JSON escapes/);
    expect(() => patternGrammar("^\\d$", "")).toThrow(/uses \\d/);
  });
});
