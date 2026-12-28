import type { Graph, Pattern } from "@kanzo-tech/graphar";
import type { Finding } from "@kanzo-tech/ui";
import type { Condition } from "@kanzo-tech/analytics";
import { jsonSchema, type JSONSchema7 } from "ai";
import { defineTask, type Decision, type Oracle } from "../task/index.js";
import { fieldsOf, foundLines, linked, previousLine, questionOf, reachedOf, typeWords, type AskContext, type AskInput, type AskSpec } from "./ask.js";

/**
 * **What the model writes for Ask: a short reading of the question, never a join.** What is counted
 * or measured, the values that pin it, what it is broken down by or lists — each name an enum of the
 * question's context — and the code makes it a spec (`specOf`): every type the reading names is
 * reached from the measured one along the graph's one shortest path, as the crossfilter carries a
 * clause; two shortest paths are a question for the person, never a guess. The spec is what it was —
 * its card, its chips, its crossfilter and its oracles are the same.
 *
 * Measured with Qwen3-4B on CPU (`packages/ai/bench` at 4978027, out of the tree since): on 30 held-out
 * questions this reading answered 16 of 20 right, where the model writing the pattern itself was
 * refused on 9 of 9 — it wrote `gender` as a vertex, two vertices with no edge between them.
 *
 * **What it cannot say:** a count of edges rather than of vertices, a type reached along a longer
 * path than the shortest, a group or a list at the far end of an edge from a type to itself, three
 * branches from the measured type, and a ranking but by the measure. Each was rare in the held-out
 * questions; a set where one is common brings back the pattern for it.
 *
 * **What would reverse it:** a model that writes the pattern as well as this reading is answered —
 * then the pattern, which says all of the above, is the one artefact again.
 */
export interface AskReading {
  /** How the model read the question, in its words, before the reading: what it attends to first. */
  readonly reading: string;
  readonly answer: "number" | "breakdown" | "list" | "ask" | "none";
  /** What is counted — a type — or the numeric property aggregated, `Type.property`. */
  readonly measure: { readonly agg: "count" | "sum" | "avg" | "min" | "max"; readonly of: string };
  /** What a breakdown is by, `Type.property`. */
  readonly group: string | null;
  /** What a list shows, `Type.property`. */
  readonly show: string | null;
  /** A value found in the data, `Type.property=value`, or a number or a date compared. */
  readonly filters: readonly ({ readonly is: string } | { readonly field: string; readonly op: "=" | ">" | "<" | ">=" | "<="; readonly value: string })[];
  readonly top: number | null;
}

/** One step of a path: the edge walked, which way, and the type it reaches. */
interface Step {
  readonly edge: string;
  readonly direction: "out" | "in";
  readonly to: string;
}

/** Every shortest path from type `from` to type `to`, each as its steps. */
function paths(graph: Graph, from: string, to: string): Step[][] {
  if (from === to) return [[]];
  let frontier: Step[][] = [[]];
  const seen = new Set([from]);
  while (frontier.length > 0) {
    const next: Step[][] = [];
    const reached: Step[][] = [];
    for (const path of frontier) {
      const at = path.at(-1)?.to ?? from;
      for (const e of graph.edgeTypes) {
        // An edge from a type to itself leads nowhere new.
        if (e.srcType === e.dstType) continue;
        const step: Step | undefined = e.srcType === at ? { edge: e.edgeType, direction: "out", to: e.dstType } : e.dstType === at ? { edge: e.edgeType, direction: "in", to: e.srcType } : undefined;
        if (!step || seen.has(step.to)) continue;
        (step.to === to ? reached : next).push([...path, step]);
      }
    }
    if (reached.length > 0) return reached;
    for (const path of next) seen.add(path.at(-1)!.to);
    frontier = next;
  }
  return [];
}

/** A variable for a type, as the spec's schema allows one: its name, lowercase first, numbered on a second. */
const variableOf = (type: string, taken: Set<string>) => {
  const base = `${type.charAt(0).toLowerCase()}${type.slice(1)}`.replace(/[^A-Za-z0-9]/g, "");
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}${n}`;
  taken.add(name);
  return name;
};

const typeOf = (field: string) => field.split(".", 1)[0]!;

/** What `specOf` makes of a reading: the spec, what is wrong with it for the model, or the paths the person chooses among. */
export type Read = { readonly spec: AskSpec } | { readonly wrong: string } | { readonly ways: readonly AskSpec[] };

/**
 * The reading as a spec: a pattern from the measured type out to each type the reading names, along
 * the one shortest path — two branches meet at the measured type, which a count then names. A field
 * becomes `variable.property` of its type's vertex, a value pinned `in`, a comparison `between`.
 * `via` picks, for each type reached two ways, the way the person chose.
 */
export function specOf(reading: AskReading, graph: Graph, via: Readonly<Record<string, number>> = {}): Read {
  const anchor = typeOf(reading.measure.of);
  if (!graph.vertexTypes.some((t) => t.type === anchor)) return { wrong: `measure.of: ${reading.measure.of} is not a type or a property of the graph.` };
  const filters = reading.filters.map((f) => ("is" in f ? { field: f.is.slice(0, f.is.indexOf("=")), value: f.is.slice(f.is.indexOf("=") + 1), op: "=" as const } : f));
  const fields = [reading.group, reading.show, ...filters.map((f) => f.field)].filter((f): f is string => Boolean(f));
  if (reading.answer === "breakdown" && !reading.group) return { wrong: "group: a breakdown says the property it is by." };
  if (reading.answer === "list" && !reading.show) return { wrong: "show: a list says the property it shows." };

  // The one shortest path to each type named, longest first; a type on a longer one's way is on it.
  const rays: Step[][] = [];
  const ambiguous: { type: string; ways: Step[][] }[] = [];
  const named = [...new Set(fields.map(typeOf))].filter((t) => t !== anchor);
  const found = named.map((type) => ({ type, ways: paths(graph, anchor, type) }));
  for (const { type, ways } of found) {
    if (ways.length === 0) return { wrong: `Nothing in the graph links ${anchor} to ${type}: ask about one of them.` };
    if (ways.length > 1 && via[type] === undefined) ambiguous.push({ type, ways });
  }
  if (ambiguous.length > 0) {
    // One question at a time: each way the first ambiguous type is reached, the rest as chosen or first.
    const [{ type, ways }] = ambiguous as [(typeof ambiguous)[number]];
    const spelt = ways.map((_, i) => specOf(reading, graph, { ...via, [type]: i }));
    const specs = spelt.flatMap((s) => ("spec" in s ? [s.spec] : "ways" in s ? [s.ways[0]!] : []));
    return specs.length > 1 ? { ways: specs } : specs.length === 1 ? { spec: specs[0]! } : spelt[0]!;
  }
  for (const { type, ways } of [...found].sort((a, b) => b.ways[0]!.length - a.ways[0]!.length)) {
    const way = ways[via[type] ?? 0]!;
    if (rays.some((ray) => ray.some((s) => s.to === type))) continue;
    rays.push(way);
  }
  if (rays.length > 2) return { wrong: `The question reaches ${rays.length} ways out from ${anchor}; a reading reaches at most two.` };

  // Two rays meet at the measured type: the first walked back to it, then the second out.
  const taken = new Set<string>();
  const vars = new Map<string, string>();
  const vertex = (type: string) => {
    const as = variableOf(type, taken);
    if (!vars.has(type)) vars.set(type, as);
    return { as, type };
  };
  const [out = [], back = []] = rays.length === 2 ? [rays[1]!, rays[0]!] : rays;
  const match: (Pattern[number])[] = [];
  const backTypes = [anchor, ...back.map((s) => s.to)];
  for (let i = back.length - 1; i >= 0; i--) {
    match.push(vertex(backTypes[i + 1]!), { edge: back[i]!.edge, direction: back[i]!.direction === "out" ? "in" : "out" });
  }
  const center = vertex(anchor);
  vars.set(anchor, center.as);
  match.push(center);
  for (const step of out) match.push({ edge: step.edge, direction: step.direction }, vertex(step.to));
  const fieldOf = (field: string) => `${vars.get(typeOf(field))}.${field.slice(field.indexOf(".") + 1)}`;

  const where: Condition[] = [];
  for (const f of filters) {
    const condition = conditionOf(graph, f);
    if ("wrong" in condition) return condition;
    const next = { ...condition.condition, field: fieldOf(f.field) } as Condition;
    // Two comparisons of one field are one range — *from 1990* and *until 1999* are the 1990s — so
    // the spec, its chips and its words hold one condition, not two with a far end each.
    const same = where.findIndex((c) => c.field === next.field && "between" in c && "between" in next);
    if (same >= 0 && "between" in next) {
      const [a, b] = (where[same] as Extract<Condition, { between: unknown }>).between as [number | string, number | string];
      const [c, d] = next.between as [number | string, number | string];
      where[same] = { ...where[same]!, between: [a > c ? a : c, b < d ? b : d] } as Condition;
    } else where.push(next);
  }
  const { agg, of } = reading.measure;
  if (agg !== "count" && !of.includes(".")) return { wrong: `measure.of: ${agg} reads a numeric property, Type.property, not ${of}.` };
  const counted = center.as !== (match[0] as { as: string }).as ? { variable: center.as } : {};
  const measure = agg === "count" ? { op: "count" as const, ...counted } : { op: agg, field: fieldOf(of) };
  const show: AskSpec["show"] =
    reading.answer === "breakdown"
      ? { kind: "chart", type: "bar", x: fieldOf(reading.group!), y: measure }
      : reading.answer === "list"
        ? { kind: "table", columns: [fieldOf(reading.show!)] }
        : { kind: "stat", measure };
  return { spec: { match: match as Pattern, ...(where.length ? { where } : {}), show, ...(reading.top ? { top: reading.top } : {}) } };
}

/** The far ends a comparison is a `between` of. */
const [LOWEST, HIGHEST, FIRST_DAY, LAST_DAY] = [-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, "0001-01-01", "9999-12-31"];

/**
 * A filter as a spec's condition: a value pinned `in`, a comparison `between` the far ends. A year
 * on a date is the whole year. A strict comparison on whole numbers moves by one; on a fraction or a
 * date it is the inclusive one, a day or a fraction off — the spec has no strict bound to say it with.
 */
function conditionOf(graph: Graph, filter: { field: string; op: string; value: string }): { condition: Omit<Condition, "field"> } | { wrong: string } {
  const [type, property] = [typeOf(filter.field), filter.field.slice(filter.field.indexOf(".") + 1)];
  const stat = fieldsOf(graph, type).find((f) => f.name === property);
  if (!stat) return { wrong: `${filter.field} is not a property of the graph.` };
  const { op, value } = filter;
  if (stat.kind === "categorical" || (op === "=" && stat.kind === "numeric")) {
    if (op !== "=") return { wrong: `${filter.field} holds text: it is pinned to a value, not compared.` };
    return { condition: { in: [stat.kind === "numeric" ? Number(value) : value] } };
  }
  if (stat.kind === "numeric") {
    const n = Number(value);
    if (!Number.isFinite(n)) return { wrong: `«${value}» is not a number.` };
    const whole = stat.dataType === "int32" || stat.dataType === "int64";
    const step = whole && (op === ">" || op === "<") ? 1 : 0;
    return { condition: { between: op.startsWith(">") ? [n + step, HIGHEST] : [LOWEST, n - step] } };
  }
  const year = /^\d{4}$/.test(value) ? Number(value) : undefined;
  if (stat.dataType === "year") {
    if (year === undefined) return { wrong: `«${value}» is not a year.` };
    const between: [number, number] = op === "=" ? [year, year] : op.startsWith(">") ? [year + (op === ">" ? 1 : 0), 9999] : [1, year - (op === "<" ? 1 : 0)];
    return { condition: { between } };
  }
  if (year !== undefined) {
    const [from, to] = [`${value}-01-01`, `${value}-12-31`];
    const between: [string, string] =
      op === "=" ? [from, to] : op === ">" ? [`${year + 1}-01-01`, LAST_DAY] : op === ">=" ? [from, LAST_DAY] : op === "<" ? [FIRST_DAY, `${year - 1}-12-31`] : [FIRST_DAY, to];
    return { condition: { between } };
  }
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return { wrong: `«${value}» is not a date: write it YYYY-MM-DD, or a year.` };
  return { condition: { between: op === "=" ? [value, value] : op.startsWith(">") ? [value, LAST_DAY] : [FIRST_DAY, value] } };
}

/**
 * The decision two shortest paths raise: one option per spec, its words the spec's, and its id the
 * spec itself as JSON — what the reply carries back, and the transport asks with no model.
 */
const waysOf = (ways: readonly AskSpec[]): Decision => ({
  id: WAY,
  question: "The data links these two ways. Which did you mean?",
  // Each way named by the types it walks: the question reads the same both ways, so the words alone
  // offered two identical options (Qwen3-4B on WebGPU, `nobel-universities-in-view`, at fcd4325).
  options: ways.map((spec) => ({ id: JSON.stringify(spec), label: `${questionOf(spec)}, through ${spec.match.flatMap((v) => ("type" in v ? [typeWords(v.type)] : [])).join(" and ")}` })),
});

/** The id of the decision two paths raise. */
export const WAY = "way";

/**
 * The oracle the graph is: the reading is a spec along one shortest path. What is wrong goes back to
 * the model; two paths are the person's to choose.
 */
const reads: Oracle<AskInput, AskReading> = (reading, input) => {
  if (reading.answer === "ask" || reading.answer === "none") return undefined;
  const read = specOf(reading, input.graph);
  const refuse = (message: string): Finding<string> => ({ severity: "violation", rule: { id: "reads", label: "Reads the graph" }, place: "", message });
  return "wrong" in read ? refuse(read.wrong) : "ways" in read ? { decision: waysOf(read.ways) } : undefined;
};

const RULES = `Answer kinds: "number" is one number (how many, what average); "breakdown" is a number per value of one property (by, per, top N); "list" is the values of one property for the rows that match (which, who, list).
If the question can be read two different ways over this data, answer "ask". If the data cannot answer it (a property it needs does not exist, or it asks why), answer "none". Never guess a property that is not listed. Ask only when the two readings would give different answers: a question that names its values plainly is not ambiguous, and most questions are not.`;

const READING = `You read a question about a graph's data as a short structured reading. Use only the names offered.
measure.of is what is counted (a type) or the numeric property aggregated. group is the property a breakdown is by; show is the property a list shows. A filter "is" pins a value found in the data; a comparison filters a number or a date. Paths between types are found for you: never mention them. top keeps the first n, ordered by the measure.
First write in "reading" how you read the question, in a few words; then the reading itself.
${RULES}
Examples, over a graph of Book (title, year, pages), Author (name, country) and Book -writtenBy-> Author:
"How many books by Italian authors?" → {"reading":"count books whose author's country is Italy","answer":"number","measure":{"agg":"count","of":"Book"},"group":null,"show":null,"filters":[{"is":"Author.country=Italy"}],"top":null}
"How many books from before 1950?" → {"reading":"count books, year before 1950","answer":"number","measure":{"agg":"count","of":"Book"},"group":null,"show":null,"filters":[{"field":"Book.year","op":"<","value":"1950"}],"top":null}
"Books by French authors" → {"reading":"list book titles whose author's country is France","answer":"list","measure":{"agg":"count","of":"Book"},"group":null,"show":"Book.title","filters":[{"is":"Author.country=France"}],"top":null}
"Average pages per country" → {"reading":"average pages, broken down by author country","answer":"breakdown","measure":{"agg":"avg","of":"Book.pages"},"group":"Author.country","show":null,"filters":[],"top":null}`;

/** The names a reading may use, from the context: the types it reaches, their properties, and the values found or commonest. */
function namesOf(input: AskInput, context: AskContext) {
  const { graph } = input;
  const reached = reachedOf(graph, context);
  const types = graph.vertexTypes.filter((t) => reached.has(t.type)).map((t) => t.type);
  const fields = types.flatMap((type) => fieldsOf(graph, type).map((f) => ({ name: `${type}.${f.name}`, kind: f.kind })));
  const values = [
    ...context.found.map((f) => `${f.type}.${f.property}=${f.value}`),
    ...Object.entries(context.values).flatMap(([field, values]) => (reached.has(typeOf(field)) ? values.map((v) => `${field}=${v}`) : [])),
  ];
  return { types, fields, values: [...new Set(values)] };
}

/** The reading's schema: every name an enum of the context's. */
export function readingSchema(input: AskInput, context: AskContext): JSONSchema7 {
  const { types, fields, values } = namesOf(input, context);
  const numeric = fields.filter((f) => f.kind === "numeric").map((f) => f.name);
  const compared = fields.filter((f) => f.kind !== "categorical").map((f) => f.name);
  const nullable = (names: readonly string[]): JSONSchema7 => (names.length ? { anyOf: [{ type: "string", enum: [...names] }, { type: "null" }] } : { type: "null" });
  const filter: JSONSchema7[] = [
    ...(values.length ? [{ type: "object", properties: { is: { type: "string", enum: values } }, required: ["is"], additionalProperties: false } as JSONSchema7] : []),
    ...(compared.length
      ? [
          {
            type: "object",
            properties: { field: { type: "string", enum: compared }, op: { type: "string", enum: ["=", ">", "<", ">=", "<="] }, value: { type: "string", pattern: "^[0-9][0-9:. -]*$" } },
            required: ["field", "op", "value"],
            additionalProperties: false,
          } as JSONSchema7,
        ]
      : []),
  ];
  return {
    type: "object",
    properties: {
      reading: { type: "string" },
      answer: { type: "string", enum: ["number", "breakdown", "list", "ask", "none"] },
      measure: {
        type: "object",
        properties: { agg: { type: "string", enum: ["count", "sum", "avg", "min", "max"] }, of: { type: "string", enum: [...types, ...numeric] } },
        required: ["agg", "of"],
        additionalProperties: false,
      },
      group: nullable(fields.map((f) => f.name)),
      show: nullable(fields.map((f) => f.name)),
      filters: filter.length ? { type: "array", items: { anyOf: filter }, maxItems: 3 } : { type: "array", maxItems: 0 },
      top: { anyOf: [{ type: "integer", minimum: 1, maximum: 100 }, { type: "null" }] },
    },
    required: ["reading", "answer", "measure", "group", "show", "filters", "top"],
    additionalProperties: false,
  };
}

/** The reading's prompt: the question, the types it reaches with their properties, the values found, and the edges. */
function prompt(input: AskInput, context: AskContext): string {
  const { graph } = input;
  const reached = reachedOf(graph, context);
  return [
    `Question: ${input.question}`,
    previousLine(input),
    "Types and their properties:",
    ...graph.vertexTypes
      .filter((t) => reached.has(t.type))
      .map((t) => `- ${t.type}: ${fieldsOf(graph, t.type).map((f) => {
        const values = context.values[`${t.type}.${f.name}`];
        return `${f.name} (${f.kind}${values?.length ? `: ${values.join(", ")}` : ""})`;
      }).join("; ")}`),
    ...foundLines(context),
    "Edges, from source to destination:",
    ...graph.edgeTypes.filter((e) => reached.has(e.srcType) && reached.has(e.dstType)).map((e) => `- ${e.srcType} -${e.edgeType}-> ${e.dstType}`),
  ]
    .filter(Boolean)
    .join("\n");
}

/** The Task the model is asked for Ask: the question read short, made a spec by the graph. */
export const askReading = defineTask<AskInput, AskReading, AskContext>({
  name: "ask-reading",
  context: linked,
  instructions: READING,
  prompt,
  output: (input, context) =>
    jsonSchema<AskReading>(readingSchema(input, context), {
      validate: (value) =>
        typeof value === "object" && value !== null && "answer" in value && "measure" in value
          ? { success: true, value: value as AskReading }
          : { success: false, error: new TypeError("An answer is a reading: { reading, answer, measure, group, show, filters, top }.") },
    }),
  verify: [reads],
});
