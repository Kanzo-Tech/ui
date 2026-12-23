// A prototype, for the bench only: a question's words linked to the graph's types, fields and values,
// and a spec built from them with no model — to measure how much of the bench that alone answers.
import type { Graph } from "@kanzo-tech/graphar";
import type { Engine } from "@kanzo-tech/graphar";
import { fieldsOf, type AskSpec } from "../src/data/ask.js";

/** English's irregular plurals a reader writes for a type. */
const IRREGULAR: Record<string, string> = { people: "person", men: "man", women: "woman", children: "child" };
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const OPEN = { numeric: [-1e15, 1e15], temporal: ["0001-01-01", "9999-12-31"] } as const;

/** Every value of every categorical property, up to a thousand each — looked up in the data, not a sample. */
const everyValue = new WeakMap<Graph, Promise<Record<string, string[]>>>();
function valuesAll(graph: Graph, engine: Engine) {
  let read = everyValue.get(graph);
  if (!read) {
    read = (async () => {
      const out: Record<string, string[]> = {};
      for (const t of graph.vertexTypes) {
        for (const f of fieldsOf(graph, t.type).filter((f) => f.kind === "categorical" && f.name !== "subject" && f.name !== "url" && f.name !== "content")) {
          const table = await engine.query(graph.values(t.type, f.name, { limit: 1000 }).sql, { signal: new AbortController().signal });
          const col = table.getChild("value");
          out[`${t.type}.${f.name}`] = Array.from({ length: table.numRows }, (_, i) => String(col?.get(i)));
        }
      }
      return out;
    })();
    everyValue.set(graph, read);
  }
  return read;
}

const stem = (w: string) => IRREGULAR[w.toLowerCase()] ?? w.toLowerCase().replace(/ies$/, "y").replace(/(ches|shes|sses|xes)$/, (m) => m.slice(0, -2)).replace(/([^s])s$/, "$1");
const tokens = (text: string) => text.replace(/([a-z])([A-Z])/g, "$1 $2").split(/[^\p{L}\p{N}.]+/u).filter(Boolean).map((w) => w.replace(/\.$/, ""));
const phrase = (text: string) => tokens(text).map(stem).join(" ");
const variable = (type: string) => type[0]!.toLowerCase() + type.slice(1);

/** Where `needle`'s words stand in `hay`'s, whole: an index, or -1. */
const at = (hay: string[], needle: string[]) => {
  for (let i = 0; i + needle.length <= hay.length; i++) if (needle.every((w, j) => hay[i + j] === w)) return i;
  return -1;
};

const LABELS = ["name", "title", "first name", "firstName"];
const NUMBER = /^-?\d+(\.\d+)?$/;

export async function wordsSpec(question: string, graph: Graph, engine: Engine): Promise<AskSpec | null> {
  const q = tokens(question);
  const s = q.map(stem);
  const text = s.join(" ");
  const values = await valuesAll(graph, engine);
  const types = graph.vertexTypes.filter((t) => t.count > 0).map((t) => t.type);

  // Types by name; fields by name; values by every word.
  const namedTypes = types.map((t) => ({ t, i: at(s, phrase(t).split(" ")) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i).map((x) => x.t);
  const valueHits: { type: string; field: string; value: string; i: number }[] = [];
  for (const [key, vs] of Object.entries(values)) {
    const [type, field] = key.split(".") as [string, string];
    for (const v of vs) {
      const i = at(s, phrase(v).split(" "));
      if (i >= 0 && phrase(v).length > 1) valueHits.push({ type, field, value: v, i });
    }
  }
  // A value named by a longer value wins: "Madrid" inside "Adolfo Suárez Madrid–Barajas".
  const fieldHits = (type: string) =>
    fieldsOf(graph, type)
      .filter((f) => f.name !== "subject")
      .map((f) => ({ f, i: at(s, phrase(f.name).split(" ")) }))
      .filter((x) => x.i >= 0)
      .sort((a, b) => a.i - b.i)
      .map((x) => x.f);

  // The subject: the first type named; else the type a value names.
  const subject = namedTypes[0] ?? valueHits.map((h) => h.type).find((t) => types.includes(t));
  if (!subject) return null;
  const v = variable(subject);
  const match: AskSpec["match"][number][] = [{ as: v, type: subject }];
  const where: NonNullable<AskSpec["where"]>[number][] = [];

  // A value on another type, one edge away: walk to it.
  const reached = new Map<string, string | null>();
  const reach = (type: string) => {
    if (!reached.has(type)) reached.set(type, walk(type));
    return reached.get(type)!;
  };
  const walk = (type: string) => {
    if (type === subject) return v;
    const out = graph.edgeTypes.filter((e) => e.srcType === subject && e.dstType === type);
    const back = graph.edgeTypes.filter((e) => e.dstType === subject && e.srcType === type);
    // Through a type between: Laureate <-laureate- LaureateAward -category-> Category.
    if (out.length + back.length === 0) {
      for (const mid of types) {
        const a = graph.edgeTypes.filter((e) => (e.srcType === mid && e.dstType === subject) || (e.dstType === mid && e.srcType === subject));
        const b = graph.edgeTypes.filter((e) => (e.srcType === mid && e.dstType === type) || (e.dstType === mid && e.srcType === type));
        if (a.length === 1 && b.length === 1) {
          const m = variable(mid);
          match.push({ edge: a[0]!.edgeType, direction: a[0]!.srcType === subject ? "out" : "in" }, { as: m, type: mid });
          match.push({ edge: b[0]!.edgeType, direction: b[0]!.srcType === mid ? "out" : "in" }, { as: variable(type), type });
          return variable(type);
        }
      }
      return null;
    }
    if (out.length + back.length > 1) return null;
    const e = out[0] ?? back[0]!;
    match.push({ edge: e.edgeType, direction: out[0] ? "out" : "in" }, { as: variable(type), type });
    return variable(type);
  };

  // One value named on several types — *Chrome*, a person's browser and a comment's — is the subject's.
  const kept = valueHits.filter((h) => h.type === subject || !valueHits.some((o) => o.value === h.value && o.type === subject));
  const seen = new Set<string>();
  for (const h of kept) {
    if (seen.has(h.value)) continue;
    seen.add(h.value);
    const at = reach(h.type);
    if (at) where.push({ field: `${at}.${h.field}`, in: [h.value] });
  }

  // A number after a comparison, on the field named or the subject's only numeric or temporal field.
  const fields = fieldHits(subject);
  const numeric = fieldsOf(graph, subject).filter((f) => f.kind === "numeric" || f.kind === "temporal");
  const cmp = s.findIndex((w, i) => ["above", "over", "after", "before", "below", "under", "than", "in", "from", "since"].includes(w) && (NUMBER.test(s[i + 1] ?? "") || (MONTHS.includes(s[i + 1] ?? "") && NUMBER.test(s[i + 2] ?? ""))));
  if (cmp >= 0) {
    const month = MONTHS.indexOf(s[cmp + 1]!);
    if (month >= 0) s.splice(cmp + 1, 1);
    const n = Number(s[cmp + 1]);
    const word = s[cmp];
    const field =
      fields.find((f) => f.kind === "numeric" || f.kind === "temporal") ??
      (/born|birth/.test(text) ? numeric.find((f) => /birth/.test(f.name)) : undefined) ??
      (numeric.length === 1 ? numeric[0] : numeric.find((f) => f.kind === (n > 1800 && n < 2100 ? "temporal" : "numeric")) ?? numeric.find((f) => f.kind === "numeric" && n > 1800 && n < 2100));
    if (field) {
      const year = field.kind === "temporal";
      const mm = String(month + 1).padStart(2, "0");
      const lo = year ? (month >= 0 ? `${n}-${mm}-01` : `${n}-01-01`) : n;
      const hi = year ? `${n + 1}-01-01` : n;
      const between: [unknown, unknown] | null =
        word === "in" ? (year ? [`${n}-01-01`, `${n}-12-31`] : [n, n]) : ["above", "over", "after", "than"].includes(word!) ? [year ? `${n + 1}-01-01` : n + (Number.isInteger(n) ? 1 : 0), null] : ["from", "since"].includes(word!) ? [lo, null] : [null, year ? `${n - 1}-12-31` : n - (Number.isInteger(n) ? 1 : 0)];
      void hi;
      const open = OPEN[field.kind as "numeric" | "temporal"];
      where.push({ field: `${v}.${field.name}`, between: [between[0] ?? open[0], between[1] ?? open[1]] } as never);
    }
  }

  const top = (() => {
    const i = s.indexOf("top");
    return i >= 0 && NUMBER.test(s[i + 1] ?? "") ? Number(s[i + 1]) : /\b(most|highest|largest)\b/.test(text) ? 1 : undefined;
  })();
  const by = s.findIndex((w) => w === "by" || w === "per" || w === "each");
  const byField = by >= 0 ? (() => {
    const rest = s.slice(by + 1);
    for (const t of [subject, ...types]) {
      const f = fieldsOf(graph, t).find((f) => f.name !== "subject" && at(rest, phrase(f.name).split(" ")) === 0);
      if (f) return { t, f };
    }
    const t = types.find((t) => at(rest, phrase(t).split(" ")) === 0);
    if (t) return { t, f: fieldsOf(graph, t).find((f) => LABELS.includes(f.name))! };
    return null;
  })() : null;

  const label = (t: string) => fieldsOf(graph, t).find((f) => LABELS.includes(f.name))?.name;
  // *Top 3 countries where laureates were born*, *tag classes by number of tags*: the second type
  // named is counted, by the first one's label.
  const numberOf = s.findIndex((w, i) => w === "number" && s[i + 1] === "of");
  if ((top !== undefined || numberOf >= 0) && namedTypes.length >= 2) {
    const [by, counted] = [namedTypes[0]!, namedTypes[1]!];
    const c = variable(counted);
    const m: AskSpec["match"][number][] = [{ as: c, type: counted }];
    const e = graph.edgeTypes.filter((e) => (e.srcType === counted && e.dstType === by) || (e.dstType === counted && e.srcType === by));
    if (e.length !== 1) return null;
    m.push({ edge: e[0]!.edgeType, direction: e[0]!.srcType === counted ? "out" : "in" }, { as: variable(by), type: by });
    return { match: m, ...(top ? { top } : {}), show: { kind: "chart", type: "bar", x: `${variable(by)}.${label(by)}`, y: { op: "count" } } } as AskSpec;
  }
  const w = where.length ? { where } : {};
  if (s[0] === "how" && s[1] === "many") return { match, ...w, show: { kind: "stat", measure: { op: "count" } } } as AskSpec;
  if (byField) {
    const at = byField.t === subject ? v : reach(byField.t);
    if (!at) return null;
    return { match, ...w, ...(top ? { top } : {}), show: { kind: "chart", type: "bar", x: `${at}.${byField.f.name}`, y: { op: "count" } } } as AskSpec;
  }
  const l = label(subject);
  if (!l) return null;
  return { match, ...w, ...(top ? { top } : {}), show: { kind: "table", columns: [`${v}.${l}`] } } as AskSpec;
}
