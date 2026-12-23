import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * The layers of `design/graph`, held where they can be read off the source: the graph reads a
 * GraphAr graph through the `Graph` `@kanzo-tech/graphar` answers, takes its types and nothing
 * else from that package, and imports nothing of fossil's; it names no column GraphAr defines — the
 * `Graph` names each relation and index; every statement is built from mosaic-sql's nodes, in the
 * modules that read rows, and none is written in a string; no module past the size a named reference is the shape of; and a core that
 * knows nothing of React or cosmos.gl.
 *
 * What it cannot prove: a query assembled from fragments no one of which looks like SQL, or a value
 * reached through a re-export under another name. It reads literals and import declarations, and
 * nothing else.
 */

const SRC = dirname(fileURLToPath(import.meta.url));
const modules = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((name) => /\.tsx?$/.test(name) && !name.includes(".test."))
  .map((name) => ({ name, text: readFileSync(join(SRC, name), "utf8") }));

const parse = (name: string, text: string) =>
  ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

/**
 * Upper-case, as every query this package ever wrote spelled them — prose says "where" too. And the
 * table function that opens a file: the graph reads a footer through `parquet_metadata` and
 * `parquet_kv_metadata`, in a template inside a node, and never a chunk itself.
 */
const SQL = /\b(SELECT|FROM|WHERE|JOIN|CREATE (OR REPLACE )?(VIEW|TABLE))\s|read_parquet/;

/** What a GraphAr chunk calls its columns, and what its catalog calls its tables: the `Graph`'s to name. */
const GRAPHAR = /_graphAr|graphar_/;

/** What graphar exports that says what a data type is, and reads nothing: the values the graph may take from it. */
const TYPING = new Set(["isNumeric", "isTemporal", "isTextual", "NUMERIC", "TEMPORAL", "TEXTUAL", "DATA_TYPES"]);

/**
 * The modules that build a statement: the rows, a vertex's relations, where its figures rank among its
 * type's, and the crossfilter's client. Every other read is the `Graph`'s.
 */
const READERS = new Set(["core/source.ts", "core/relations.ts", "core/ranks.ts", "core/client.ts"]);

describe("the graph's layers", () => {
  it("scans a corpus that has not quietly shrunk", () => {
    expect(modules.length).toBeGreaterThan(20);
    for (const { name, text } of modules) expect(text.includes("\0"), `${name} contains a NUL byte`).toBe(false);
  });

  it("builds statements only where it reads, writes none in a string, names no GraphAr column, and takes from graphar only what a data type is", () => {
    const offenders: string[] = [];
    const builders = new Set<string>();
    for (const { name, text } of modules) {
      const visit = (node: ts.Node): void => {
        const literal = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node);
        if (literal && SQL.test(node.text)) offenders.push(`${name}: SQL in a string — ${node.text.slice(0, 60)}`);
        if (literal && GRAPHAR.test(node.text)) offenders.push(`${name}: a GraphAr name in a string — ${node.text.slice(0, 60)}`);
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
          const from = node.moduleSpecifier.text;
          if (from.startsWith("@uwdata/")) offenders.push(`${name}: imports ${from}, which @kanzo-tech/mosaic re-exports`);
          if (from.startsWith("@fossil-lang/")) offenders.push(`${name}: imports ${from}; the contract is the Graph`);
          // What a data type is, graphar's families and their guards, is the one value the graph takes
          // from it: they read nothing. Anything else — `attach` first — is the page's.
          const named = node.importClause?.namedBindings;
          const values = node.importClause?.isTypeOnly
            ? []
            : named && ts.isNamedImports(named)
              ? named.elements.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text)
              : ["*"];
          if (from.startsWith("@kanzo-tech/graphar") && values.some((v) => !TYPING.has(v))) {
            offenders.push(`${name}: imports ${from} as a value; the page attaches the graph, and the graph is handed it`);
          }
          const bindings = node.importClause?.namedBindings;
          if (from === "@kanzo-tech/mosaic" && bindings && ts.isNamedImports(bindings)) {
            if (bindings.elements.some((e) => e.name.text === "Query" && !e.isTypeOnly)) builders.add(name);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(parse(name, text));
    }
    expect(offenders).toEqual([]);
    expect([...builders].sort(), "a statement is built only where the graph reads").toEqual([...READERS].sort());
    // The pattern still sees a statement, so the first rule is not passing because it went blind.
    expect(SQL.test("SELECT id FROM t WHERE x")).toBe(true);
    expect(GRAPHAR.test("_graphArVertexIndex")).toBe(true);
  });

  it("keeps every module under four hundred lines", () => {
    const long = modules
      .map(({ name, text }) => ({ name, lines: text.split("\n").length }))
      .filter(({ lines }) => lines > 400)
      .map(({ lines, name }) => `${name}: ${lines} lines`);
    expect(long, "a module past the budget is a layer doing a second layer's work").toEqual([]);
  });

  it("keeps the core free of React and of cosmos.gl", () => {
    const offenders: string[] = [];
    for (const { name, text } of modules.filter((m) => m.name.startsWith("core"))) {
      const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
          const from = node.moduleSpecifier.text;
          const typeOnly = node.importClause?.isTypeOnly ?? false;
          if (from === "react" || from.startsWith("@cosmos.gl/")) offenders.push(`${name}: imports ${from}`);
          if (from.startsWith("../") && !typeOnly) offenders.push(`${name}: imports ${from} as a value`);
        }
        ts.forEachChild(node, visit);
      };
      visit(parse(name, text));
    }
    expect(offenders).toEqual([]);
  });
});
