import type { Graph } from "@kanzo-tech/graphar";
import { relationOf, type Selection } from "@kanzo-tech/mosaic";
import type { Proposal } from "../task/index.js";
import { checkSpec, fieldsOf, type AskInput, type AskShown, type AskSpec } from "./ask.js";

/** The vertex types of each relation the page's chips are on: an answer must reach one of each. */
const underOf = (selection?: Selection) => {
  const relations = new Map(
    (selection?.clauses ?? []).flatMap((clause) => {
      const r = relationOf(clause);
      return r ? [[r.key, r] as const] : [];
    }),
  );
  return [...relations.values()].map((r) => [...new Set(r.roots.map((v) => v.type))]);
};

/**
 * **Questions to start from, read off the graph's schema** — no model: a type's count, a type by one of
 * its categories, a type across an edge by a category of what it reaches, taken in turn so the first
 * few differ, each checked by Ask's oracles as a chart the agent shows is. `Chat` takes them as they are;
 * a host sends each as the question its spec reads (`questionOf`), which the agent answers as any other.
 *
 * Under the page's filter, only questions whose pattern holds a filtered type — another type's count
 * would be of what the filtered rows reach, which its words do not say.
 *
 * Not the model's own offers: measured on an Apple M4 Pro with Qwen3-4B, four specs in one answer took
 * 25–42 s — a panel's first sight is no time to wait — and named values the data may not hold. What
 * would reverse it: a model that writes four in the time a person reads the panel, and whose offers
 * the oracles keep.
 */
export async function askOffers(
  options: Pick<AskInput, "graph" | "engine"> & { readonly selection?: Selection; readonly count?: number },
): Promise<Proposal<AskSpec>[]> {
  const { engine, graph, selection, count = 4 } = options;
  const input: AskInput = { graph, engine, under: underOf(selection) };
  const offered: Proposal<AskSpec>[] = [];
  // Under a filter, only a question about a filtered type: *How many posts are there?* under a chip
  // on comments counts the posts those comments reach, which its words do not say.
  const filtered = (spec: AskSpec) =>
    (input.under ?? []).every((types) => spec.match.some((m) => "type" in m && types.includes(m.type)));
  for (const [n, value] of startsOf(graph).entries()) {
    if (offered.length === count) break;
    if (!filtered(value)) continue;
    if ((await checkSpec(value, input)).length === 0) offered.push({ id: `ask-${n}`, task: "ask", value, target: { add: "" }, verdict: { ok: true }, attempts: 0 });
  }
  return offered;
}

/** A vertex's variable: its type's name, lowercased at its start — `LaureateAward`, `laureateAward`. */
const variableOf = (type: string) => {
  const word = type.replace(/[^A-Za-z0-9]/g, "");
  return /^[A-Za-z]/.test(word) ? word[0]!.toLowerCase() + word.slice(1) : `v${word}`;
};

/**
 * A type's first category: a few-valued categorical dimension a bar can be drawn by, shared by at
 * least two of its vertices on average — one that names each of them (a country's name) is no category.
 */
const categoryOf = (graph: Graph, type: string) => {
  const count = graph.vertexTypes.find((t) => t.type === type)?.count ?? 0;
  return fieldsOf(graph, type).find((f) => f.kind === "categorical" && f.role === "dimension" && f.distinct > 1 && f.distinct <= CATEGORIES && f.distinct * 2 <= count)?.name;
};

/** At most this many bars: past it, a category is a list to read, not a chart to see. */
const CATEGORIES = 30;

/**
 * **Every question the schema starts, one per type in turn** — each type's chart first: by one of its
 * categories, else across an edge by a category of what it reaches; then the count of each type not
 * asked about yet; then what is left — so four pills are four types while there are four with
 * something to ask, not four ways into the largest. Across an edge only by a category the type does not hold itself: *comments
 * by person browser used* beside *comments by browser used* reads as the same question twice. A
 * category already offered goes to the back: *posts by browser used* after *comments by browser used*
 * is no new question. Ángel, on LDBC, read four questions about comments as Ask answering only those.
 */
function startsOf(graph: Graph): AskSpec[] {
  const types = graph.vertexTypes.filter((t) => t.count > 0);
  const bar = (x: string) => ({ kind: "chart", type: "bar", x, y: { op: "count" } }) as AskShown;
  const queues = types.map(({ type }): AskSpec[] => {
    const v = variableOf(type);
    const own = categoryOf(graph, type);
    const held = new Set(fieldsOf(graph, type).map((f) => f.name));
    const by: AskSpec[] = own ? [{ match: [{ as: v, type }], show: bar(`${v}.${own}`) }] : [];
    const across = graph.edgeTypes.flatMap((e): AskSpec[] => {
      const category = e.srcType === type && e.count > 0 ? categoryOf(graph, e.dstType) : undefined;
      if (!category || held.has(category)) return [];
      const to = e.dstType === type ? `${v}2` : variableOf(e.dstType);
      return [{ match: [{ as: v, type }, { edge: e.edgeType, direction: "out" }, { as: to, type: e.dstType }], show: bar(`${to}.${category}`) }];
    });
    return [...by, ...across].slice(0, 1);
  });
  const charts = queues.flat();
  const named = (spec: AskSpec) => (spec.show.kind === "chart" ? spec.show.x.slice(spec.show.x.indexOf(".") + 1) : undefined);
  const seen = new Set<string>();
  const fresh: AskSpec[] = [];
  const again: AskSpec[] = [];
  for (const spec of charts) {
    const category = named(spec)!;
    (seen.has(category) ? again : fresh).push(spec);
    seen.add(category);
  }
  const asked = new Set(fresh.map((spec) => (spec.match[0] as { type: string }).type));
  const counts = types.map(({ type }): AskSpec => ({ match: [{ as: variableOf(type), type }], show: { kind: "stat", measure: { op: "count" } } }));
  const first = (spec: AskSpec) => asked.has((spec.match[0] as { type: string }).type);
  // Then a figure over each type's measures — its average, then its largest, of a second measure where
  // there is one — round by round across the types, so a graph of one type with no category (stations
  // and their trips) starts four ways and not once: it offered only *How many stations are there?*.
  const figures = types.map(({ type }): AskSpec[] => {
    const v = variableOf(type);
    const measures = fieldsOf(graph, type).filter((f) => f.kind === "numeric" && f.role === "measure");
    const stat = (op: "avg" | "max", field: string): AskSpec => ({ match: [{ as: v, type }], show: { kind: "stat", measure: { op, field: `${v}.${field}` } } });
    return measures.length === 0 ? [] : [stat("avg", measures[0]!.name), stat("max", (measures[1] ?? measures[0]!).name)];
  });
  const rounds = Array.from({ length: 2 }, (_, round) => figures.flatMap((queue) => queue.slice(round, round + 1))).flat();
  return [...fresh, ...counts.filter((c) => !first(c)), ...again, ...counts.filter(first), ...rounds];
}
