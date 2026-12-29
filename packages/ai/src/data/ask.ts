"use client";

import type { Engine, Graph, Pattern, VertexPattern } from "@kanzo-tech/graphar";
import {
  measureLabel,
  fieldStats,
  parseTile,
  patternColumns,
  type Condition,
  type FieldStat,
  type Tile,
} from "@kanzo-tech/analytics";
import type { Finding } from "@kanzo-tech/ui";
import type { Answer, AnswerRelation } from "./answer.js";

/**
 * **What Ask's `show` writes, and what checks it.** A spec — the pattern it reads, how it is shown,
 * what it is narrowed to — as SQL/PGQ writes a `MATCH`: a vertex, then an edge and a vertex, each
 * vertex named, and every field `variable.property`. Nothing of it is resolved here: the graph's own
 * `match` is the oracle (`checkSpec`), and a pattern or a field the graph does not have is a finding at
 * its pointer before anything runs.
 */

/**
 * What a spec is read over: the graph, the engine it is attached on, and the page it is on. What each
 * type and property is and holds is the graph's — its descriptions, and the values it is asked for
 * (`Graph.values`).
 */
export interface AskInput {
  readonly graph: Graph;
  /** The engine the graph is attached on: what a property's values are read on. */
  readonly engine: Engine;
  /** The vertex types of each relation the page's chips are on: the answer must reach one of each. */
  readonly under?: readonly (readonly string[])[];
}

/** A tile as the model writes one: without what only the page gives it — its id, its width, its origin — and with its conditions and its ranking beside it. */
export type AskShown = Tile extends infer T ? (T extends Tile ? Omit<T, "id" | "span" | "origin" | "where" | "top"> : never) : never;

/**
 * **What the model writes**: the pattern it reads, `match`, its first vertex the one measured, and a
 * tile whose every field is `variable.property` — with the tile's conditions and its ranking beside
 * it, as a Malloy query writes `where:` beside `group_by:`. `askAnswer` makes it an `Answer`.
 */
export interface AskSpec {
  readonly match: Pattern;
  readonly where?: readonly Condition[];
  readonly show: AskShown;
  /** Keeps the bars the measure ranks first, or a table's first rows. */
  readonly top?: number;
}

/**
 * **A value the question names, found in the data** — where it is, and the words it was found by,
 * so what the model is offered can be traced back to the question. `whole`: the value is those
 * words; `word`: the value holds that word (*Bilbao* in *Bilbao Airport*); `alike`: a one-word value
 * spelt alike (*Chrom* for *Chrome*).
 */
export interface AskFound {
  readonly type: string;
  readonly property: string;
  readonly value: string;
  readonly words: string;
  readonly how: "whole" | "alike";
}

/** At most this many distinct values, and a property's commonest are offered: past it, a name is not a category. */
const VALUED = 50;

/** How many of a property's commonest values the model is shown. */
const SHOWN = 6;

/**
 * **A pattern, with its fields as the graph describes them** — what Ask is offered and what its
 * answer's card draws by, so the model and the card are told the same: `fieldStats` over the
 * graph's descriptions of the pattern's properties (`patternColumns`). Nothing is read.
 */
export function answerRelation(pattern: Pattern, graph: Graph): AnswerRelation {
  const { columns, described } = patternColumns(graph, pattern);
  return { pattern, columns, fields: fieldStats(described) };
}

/** A type's own fields, by property name: what the model is told a type holds. */
export function fieldsOf(graph: Graph, type: string): FieldStat[] {
  const of = graph.vertexTypes.find((t) => t.type === type);
  return fieldStats((of?.properties ?? []).map((property) => ({ name: property.name, property })));
}

const asked = new WeakMap<Graph, Promise<Record<string, readonly string[]>>>();

/** The `value` column of `Graph.values`' SQL, run on `engine`. */
async function valuesRead(engine: Engine, sql: string): Promise<string[]> {
  const answer = await engine.query(sql, { signal: new AbortController().signal });
  const value = answer.getChild("value");
  return Array.from({ length: answer.numRows }, (_, i) => String(value?.get(i)));
}

/**
 * The commonest values of every few-valued categorical property, by `Type.property` — what a
 * question's words are linked through and what the model may write in a condition. Asked of the
 * graph once per graph, a query per property; a read that fails is not kept.
 */
/**
 * The values a question may name, of those a property listed: none when the property is prose — its
 * typical value longer than a name ({@link SHORT}), as a prize's motivation (median 78 characters) or a
 * post's content (106) — and of any other only those a name's length. A motivation offered as a value is
 * one the model pins a count to; cut value by value, the shorter motivations still came through.
 */
function namesOf(values: readonly string[]): string[] {
  const lengths = values.map((v) => v.length).sort((a, b) => a - b);
  const typical = lengths[Math.floor(lengths.length / 2)] ?? 0;
  return typical > SHORT ? [] : values.filter((v) => v.length <= SHORT);
}

export function valuesOf(graph: Graph, engine: Engine, signal?: AbortSignal): Promise<Record<string, readonly string[]>> {
  let read = asked.get(graph);
  if (!read) {
    const wanted = graph.vertexTypes.flatMap((t) =>
      fieldsOf(graph, t.type)
        .filter((f) => f.kind === "categorical" && f.role === "dimension" && f.distinct > 0 && f.distinct <= VALUED)
        .map((f) => [t.type, f.name] as const),
    );
    // Read once per graph and shared, so no one caller's signal is the read's: a caller that stops
    // (a component unmounted under React's strict mode) would otherwise hand its abort to the next.
    read = Promise.all(
      wanted.map(async ([type, property]) => [`${type}.${property}`, namesOf(await valuesRead(engine, graph.values(type, property, { limit: SHOWN }).sql))] as const),
    ).then(Object.fromEntries);
    asked.set(graph, read);
    read.catch(() => asked.delete(graph));
  }
  if (!signal) return read;
  signal.throwIfAborted();
  const stopped = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  return Promise.race([read, stopped]);
}

/** The named vertices of a pattern: each variable, and its type. */
const variablesOf = (pattern: Pattern) =>
  new Map(pattern.flatMap((element, i) => (i % 2 === 0 && element.as !== undefined ? [[element.as, (element as VertexPattern).type] as const] : [])));

/** A value this long is a sentence, not something a question names. */
const SHORT = 60;

/** How many found values the model is offered, the best first: past these, a word named everything. */
const FOUND = 30;

/** At or above this Jaro–Winkler similarity a one-word value is the word misspelt — DuckDB's own measure. */
const ALIKE = 0.92;

/** A question's words as a value is compared with them: lower case, without accents. */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** English's regular singular, of the last word: `cities`, `city`; `boxes`, `box`; `prizes`, `prize`. */
const singular = (words: string) => words.replace(/([^aeiou])ies$/, "$1y").replace(/(ss|x|ch|sh)es$/, "$1").replace(/([^s])s$/, "$1");

const quoted = (text: string) => `'${text.replace(/'/g, "''")}'`;

/**
 * **The values the question names, searched for in all of the data**, not among a sample of each
 * property's commonest: every distinct value of every text property, up to {@link SHORT} characters, against
 * the question's words. A value is found only where the question names it whole — a run of the
 * question's words equal to the value's, both read the same way, lowercase and unaccented, split on
 * anything but a letter or a digit (*Europe/Lisbon* is *europe lisbon* on both sides) — or, for a
 * one-word value, spelt alike (a typo). One query, run on the page's engine: the graph hands each
 * property's values (`Graph.values`), and DuckDB compares (`strip_accents`, `jaro_winkler_similarity`).
 *
 * **Never a word inside a longer value.** It is the value retrieval of text-to-SQL's linkers — BRIDGE
 * (Lin et al., 2020) and CodeS (Li et al., 2024) keep a value the question matches as a whole — and
 * not a guess at which part of a value a word is. A word inside a value was the third way here once,
 * and was measured out: over the 60 held-out questions it added 135 candidates and found 2 values
 * (both `Europe/Lisbon`-like, which the shared splitting finds whole), and in the full Nobel graph it
 * read *Laureates born in Germany* as *Max Born*. So a value named only in part — *Curie* for *Marie
 * Curie* — is not found, and the model writes the question without it, for the second reading to check.
 * What would reverse it: a way to tell which part of a value a word names that is not a list of words —
 * an index of the data's names with their parts, as entity linkers keep aliases.
 *
 * Why every value: in the bench (`packages/ai/bench` at 4978027, out of the tree since), the six commonest values of each few-valued
 * property held 9 of the 17 values thirty unseen questions needed; every value holds them all. What
 * would reverse it is a graph whose text columns make this query slower than the model's answer — then
 * the values are indexed once per graph rather than read per question.
 */
export async function found(question: string, over: Pick<AskInput, "graph" | "engine">, signal?: AbortSignal): Promise<AskFound[]> {
  const { graph, engine } = over;
  const tokens = plain(question);
  const terms = new Map<string, { how: AskFound["how"]; words: string }>();
  for (let n = Math.min(4, tokens.length); n >= 1; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      const run = tokens.slice(i, i + n).join(" ");
      // A plural names its singular's value: *cities* the place of type *city*.
      for (const term of [run, singular(run)]) if (!terms.has(term)) terms.set(term, { how: "whole", words: run });
    }
  }
  const rows: string[] = [];
  for (const [term, { words: said }] of terms) rows.push(`(${quoted(term)}, 'whole', ${quoted(said)})`);
  for (const token of new Set(tokens)) if (token.length >= 5) rows.push(`(${quoted(token)}, 'alike', ${quoted(token)})`);
  const properties = graph.vertexTypes.flatMap((t) =>
    fieldsOf(graph, t.type)
      .filter((f) => f.kind === "categorical" && f.dataType === "string")
      .map((f) => `SELECT ${quoted(t.type)} AS type, ${quoted(f.name)} AS property, value FROM (${graph.values(t.type, f.name, { limit: Number.MAX_SAFE_INTEGER }).sql})`),
  );
  if (rows.length === 0 || properties.length === 0) return [];
  const sql = `WITH terms(term, how, said) AS (VALUES ${rows.join(", ")}),
    v AS (SELECT type, property, value, trim(regexp_replace(lower(strip_accents(value)), '[^\\p{L}\\p{N}]+', ' ', 'g')) AS low FROM (${properties.join(" UNION ALL ")}) WHERE length(value) <= ${SHORT})
    SELECT type, property, value, how, said FROM v JOIN terms ON
      (how = 'whole' AND low = term)
      OR (how = 'alike' AND NOT contains(low, ' ') AND low <> term AND jaro_winkler_similarity(low, term) >= ${ALIKE})`;
  const answer = await engine.query(sql, { signal: signal ?? new AbortController().signal });
  const column = (name: string) => answer.getChild(name);
  const rank = { whole: 0, alike: 1 } as const;
  const best = new Map<string, AskFound>();
  for (let i = 0; i < answer.numRows; i++) {
    const f: AskFound = {
      type: String(column("type")?.get(i)),
      property: String(column("property")?.get(i)),
      value: String(column("value")?.get(i)),
      how: String(column("how")?.get(i)) as AskFound["how"],
      words: String(column("said")?.get(i)),
    };
    const key = `${f.type}.${f.property}=${f.value}`;
    const held = best.get(key);
    if (!held || rank[f.how] < rank[held.how] || (f.how === held.how && f.words.length > held.words.length)) best.set(key, f);
  }
  return [...best.values()].sort((a, b) => rank[a.how] - rank[b.how] || b.words.length - a.words.length).slice(0, FOUND);
}

/** The fields a spec shows, each with its pointer. */
function shownOf(spec: AskSpec): [at: string, field: string][] {
  const show = spec.show;
  const shown: [string, string | undefined][] =
    show.kind === "stat"
      ? [["/show/measure/field", show.measure.field], ["/show/trend", show.trend]]
      : show.kind === "chart"
        ? [["/show/x", show.x], ["/show/y/field", show.y.field], ["/show/color", show.color], ["/show/facet", show.facet]]
        : show.columns.map((c, i): [string, string] => [`/show/columns/${i}`, c]);
  return shown.filter((s): s is [string, string] => typeof s[1] === "string");
}

/** The measure a spec counts or aggregates, with its pointer. */
function measureOf(spec: AskSpec): [at: string, measure: { variable?: string }] | undefined {
  const show = spec.show;
  return show.kind === "stat" ? ["/show/measure", show.measure] : show.kind === "chart" ? ["/show/y", show.y] : undefined;
}

/** A name in words: `LaureateAward`, `laureate award`; `birth_date`, `birth date`. */
const spaced = (name: string) =>
  name
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .trim();

/**
 * English's regular plural, of the last word: `country`, `countries`; `class`, `classes`. A word
 * that already ends in a plural's lone `s` is kept: a type named in the plural, `Stations`, counts
 * `stations`, not `stationses`. What it gets wrong: a singular ending in a lone `s` but for `-us` and
 * `-is` (`bus`, `analysis` are pluralised; `lens` is not). A type named so brings back a list of them.
 */
const plural = (words: string) =>
  /[^aeiou]y$/.test(words) ? `${words.slice(0, -1)}ies` : /[^su]s$/.test(words) && !/is$/.test(words) ? words : /(s|x|z|ch|sh)$/.test(words) ? `${words}es` : `${words}s`;

/** A vertex type's name as its things are counted: `Laureate`, `laureates`; `LaureateAward`, `laureate awards`. */
export const typeWords = (type: string) => plural(spaced(type));

/**
 * **The words of a spec, as a reader would ask it** — what the pills show and the reply opens with:
 * *How many countries are there?*, *Laureates by gender*, *Mean age of laureates*. Types and
 * properties are the graph's own names in words, a property of the counted vertex without its
 * variable and any other's after its type's (*laureate gender*); a measure is worded as the tile's
 * title words it (`measureLabel`). English, as the graph's names are.
 */
/** The far ends a one-sided comparison is a `between` of (`ask-reading.ts`): said as no end at all. */
const FAR = new Set<unknown>([-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, "0001-01-01", "9999-12-31", 1, 9999]);

/** A range in words: *from 1990*, *until 1999*, *1990–1999* — never a far end's number. */
const range = ([from, to]: readonly unknown[]) => (FAR.has(to) ? `is from ${String(from)}` : FAR.has(from) ? `is until ${String(to)}` : `is ${String(from)}–${String(to)}`);

export function questionOf(spec: AskSpec): string {
  const types = new Map(spec.match.flatMap((e) => ("type" in e && e.as !== undefined ? [[e.as, e.type] as const] : [])));
  const first = spec.match[0] as VertexPattern | undefined;
  const things = (variable?: string) => typeWords((variable && types.get(variable)) ?? first?.type ?? "");
  const field = (path: string) => {
    const [variable = "", ...rest] = path.split(".");
    const property = spaced(rest.join(" "));
    return variable === first?.as || !types.has(variable) ? property : `${spaced(types.get(variable)!)} ${property}`;
  };
  const conditions = (spec.where ?? []).map((c) =>
    "in" in c ? `${field(c.field)} is ${c.in.join(" or ")}` : "between" in c ? `${field(c.field)} ${range(c.between)}` : `${field(c.field)} contains ${c.contains}`,
  );
  const where = conditions.length ? `, where ${conditions.join(" and ")}` : "";
  const show = spec.show;
  const measure = show.kind === "stat" ? show.measure : show.kind === "chart" ? show.y : undefined;
  const counted = measure?.op === "count" ? things(measure.variable) : undefined;
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  if (show.kind === "stat") return counted ? `How many ${counted} are there${where}?` : capital(`${measureLabel(show.measure, field)} of ${things()}${where}`);
  if (show.kind === "chart") return capital(`${counted ?? measureLabel(show.y, field)} by ${field(show.x)}${where}`);
  if (show.kind === "table") return capital(`${things()} with ${show.columns.map(field).join(", ")}${where}`);
  return capital(`${things()}${where}`);
}

/** The spec's tile: placed under `id`, its width the one a dashboard gives its kind, its conditions and ranking its own. */
export function askTile(spec: AskSpec, id: string): Tile {
  // A chart or a table is titled as it was asked, in words; a figure's title is its own or the tile's.
  return {
    ...spec.show,
    ...(spec.show.kind === "stat" || spec.show.title ? {} : { title: questionOf(spec) }),
    id,
    ...(spec.show.kind === "stat" ? {} : { span: spec.show.kind === "table" ? 3 : 2 }),
    ...(spec.where?.length ? { where: spec.where } : {}),
    ...(spec.top === undefined ? {} : { top: spec.top }),
  } as Tile;
}

/** The spec as the answer `AnswerCard` draws and the page reads, or `undefined` when its pattern is not the graph's. */
export function askAnswer(spec: AskSpec, input: Pick<AskInput, "graph">, id: string): Answer | undefined {
  return patterned(spec, input.graph).length === 0 ? { pattern: spec.match, tile: askTile(spec, id) } : undefined;
}

/** What an Ask oracle refuses, as a `Finding` at a JSON Pointer into the spec. */
const refused = (id: string, label: string, place: string, message: string): Finding<string> => ({
  severity: "violation",
  rule: { id, label },
  place,
  message,
});

/** What the graph's `match` says of the pattern — nothing, or why it has none — with every vertex named and the first measured. */
function patterned(spec: AskSpec, graph: Graph): Finding<string>[] {
  // Two vertices side by side is the local model's commonest slip: said at its place, with the way out.
  const astray = spec.match.findIndex((element, i) => (i % 2 === 0) !== "type" in element);
  if (astray >= 0) {
    const wanted = astray % 2 === 0 ? "a vertex { as, type }" : "an edge { edge, direction }";
    return [refused("ask/alternate", "Not vertex, edge, vertex", `/match/${astray}`, `Element ${astray} of match must be ${wanted}: a pattern alternates vertex, edge, vertex, and two types are read together only through an edge listed between them.`)];
  }
  if (spec.match.length % 2 === 0) {
    return [refused("ask/alternate", "Not vertex, edge, vertex", "/match", "A pattern ends on a vertex: add the vertex the last edge reaches.")];
  }
  const unnamed = spec.match.findIndex((element, i) => i % 2 === 0 && element.as === undefined);
  if (unnamed >= 0) return [refused("ask/unnamed", "Unnamed vertex", `/match/${unnamed}`, "Name every vertex of the pattern with `as`: its fields are written by that name.")];
  try {
    graph.match(spec.match, { columns: [] });
    return [];
  } catch (error) {
    return [refused("ask/no-match", "Not a pattern of the graph", "/match", `${(error as Error).message}. Write a pattern of the types and edges listed.`)];
  }
}

/** The oracle the graph is: its `match` reads the pattern, and every field and count is the pattern's. */
function matches(spec: AskSpec, input: AskInput): Finding<string>[] {
  const wrong = patterned(spec, input.graph);
  if (wrong.length > 0) return wrong;
  const variables = variablesOf(spec.match);
  const has = new Set(patternColumns(input.graph, spec.match).columns);
  const findings: Finding<string>[] = [];
  const field = (at: string, name: string) => {
    if (has.has(name)) return;
    const [variable = "", property] = name.split(".", 2);
    const type = variables.get(variable);
    findings.push(
      refused(
        "ask/unmatched",
        "Not a field of the pattern",
        at,
        type === undefined ? `${name}: the pattern names no vertex ${variable}.` : `${name}: ${type} has no property ${property ?? "(none)"}.`,
      ),
    );
  };
  for (const [at, name] of shownOf(spec)) field(at, name);
  (spec.where ?? []).forEach((condition, i) => field(`/where/${i}/field`, condition.field));
  const measure = measureOf(spec);
  if (measure?.[1].variable !== undefined && !variables.has(measure[1].variable)) {
    findings.push(refused("ask/unmatched", "Not a field of the pattern", `${measure[0]}/variable`, `The pattern names no vertex ${measure[1].variable} to count.`));
  }
  // The page's chips must reach the answer, or its filter keeps none of it: a type the pattern holds,
  // or one the graph's one shortest path carries to its first vertex — one of each chip's types.
  const first = (spec.match[0] as VertexPattern).type;
  const held = new Set(variables.values());
  const reaches = (type: string) => {
    if (held.has(type)) return true;
    try {
      input.graph.reach({ type, where: "TRUE" }, first);
      return true;
    } catch {
      return false;
    }
  };
  for (const types of input.under ?? []) {
    if (types.some(reaches)) continue;
    findings.push(
      refused(
        "ask/out-of-reach",
        "Out of the page's filter",
        "/match/0",
        `The page is filtered on ${types.join(" or ")}, which this answer does not reach: put one in the pattern, or measure a type with one path to it.`,
      ),
    );
  }
  return findings;
}

/** The oracle the dashboard is: the spec's tile is one a dashboard reads. */
function compiles(spec: AskSpec): Finding<string> | undefined {
  try {
    parseTile(askTile(spec, "answer"));
    return undefined;
  } catch (error) {
    // `parseTile` says where in the tile, `not a tile at y: …`; the model reads it from `show`.
    const message = (error as Error).message.replace(/^not a tile(?: at (\S+))?:/, (_, at?: string) => `${at === "top" || at?.startsWith("where") ? at : `show${at ? `.${at}` : ""}`}:`);
    return refused("ask/does-not-compile", "Not a tile", "", message);
  }
}

/**
 * **Every check a spec owes before it is shown**: the graph's `match` reads its pattern, every field
 * and count is the pattern's, it reaches the page's chips, and its tile is one a dashboard reads. What
 * is wrong goes back to the model as the tool's answer, each finding at its pointer.
 */
export async function checkSpec(spec: AskSpec, input: AskInput): Promise<Finding<string>[]> {
  const wrong = matches(spec, input);
  const tile = wrong.length === 0 ? compiles(spec) : undefined;
  return tile ? [...wrong, tile] : wrong;
}
