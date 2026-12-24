/* eslint-disable */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { it } from "vitest";
import { jsonSchema } from "ai";
import { attachFixture, queryable } from "@kanzo-tech/fixtures";
import { jsonGrammar } from "../../llm/src/json-grammar.js";
import { defineTask, runTask, verify } from "./task/index.js";
import { ask, askAnswer, answerRelation, type AskInput } from "./data/ask.js";
import { askReading, specOf } from "./data/ask-reading.js";
import { askSql, askSqlRows, sameRows } from "./data/ask-sql.js";
import { readAnswer } from "./data/read.js";

const URL = "http://localhost:8088/completions";
const model = {
  specificationVersion: "v4", provider: "llama.cpp", modelId: "local", supportedUrls: {},
  async doGenerate(options: any) {
    const messages = options.prompt.flatMap((m: any) => {
      const content = typeof m.content === "string" ? m.content : m.content.map((p: any) => ("text" in p ? p.text : "")).join("");
      return ["system", "user", "assistant"].includes(m.role) ? [{ role: m.role, content }] : [];
    });
    const grammar = options.providerOptions?.kanzo?.grammar ?? (options.responseFormat?.schema ? jsonGrammar(options.responseFormat.schema) : undefined);
    const gbnf = grammar?.replace(/\\-/g, "\\x2D");
    const prompt = messages.map((m: any) => `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`).join("") + "<|im_start|>assistant\n<think>\n\n</think>\n\n";
    const response = await fetch(URL, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt, grammar: gbnf, temperature: 0.2, top_p: 0.95, top_k: 20, max_tokens: 1200, seed: 7, stop: ["<|im_end|>"] }), signal: options.abortSignal });
    if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
    const body = (await response.json()) as any;
    const text = body.content ?? body.choices?.[0]?.text ?? "";
    return { content: [{ type: "text", text }], finishReason: { unified: "stop", raw: "stop" }, usage: { inputTokens: { total: body.tokens_evaluated }, outputTokens: { total: body.tokens_predicted } }, warnings: [] };
  },
  async doStream() { throw new Error("not streamed"); },
};

/** Direct SQL, as the bench's `sql` variant: the model writes SQL, or ASK / NONE; checked only by running it. */
const DIRECT = `You write one DuckDB SQL query answering a question about a graph's data. Each vertex type is a table of its name, its key the column id and its properties the others; each edge type is a table of two columns, src and dst, the ids of its source and its destination. A figure is one row with one number; a breakdown is two columns, the label and the number; a list is one column.
Answer with SQL whenever the tables can answer the question: { "answer": "sql", "sql": "…" }. Only if the question can be read two ways that give different answers, answer { "answer": "ask", "sql": "" }. If the data cannot answer it, answer { "answer": "none", "sql": "" }.

Examples, over Book (id, title, year), Author (id, name, country) and Book_writtenBy_Author (src, dst):
"How many books by Italian authors?" → SELECT count(*) FROM Book b JOIN Book_writtenBy_Author w ON w.src = b.id JOIN Author a ON a.id = w.dst WHERE a.country = 'Italy'
"How many books from before 1950?" → SELECT count(*) FROM Book WHERE year < 1950
"Books by French authors" → SELECT b.title FROM Book b JOIN Book_writtenBy_Author w ON w.src = b.id JOIN Author a ON a.id = w.dst WHERE a.country = 'France'
"Average pages per country" → SELECT a.country, avg(b.pages) FROM Book b JOIN Book_writtenBy_Author w ON w.src = b.id JOIN Author a ON a.id = w.dst GROUP BY 1`;
const direct = defineTask<AskInput, { answer: string; sql: string }, any>({
  name: "direct", context: askSql.context, instructions: DIRECT, prompt: askSql.prompt,
  output: () => jsonSchema<any>({ type: "object", properties: { answer: { type: "string", enum: ["sql", "ask", "none"] }, sql: { type: "string" } }, required: ["answer", "sql"], additionalProperties: false }),
  verify: [(v, i) => (v.answer === "sql" ? (askSql.verify![0] as any)({ answer: "sql", sql: v.sql }, i) : undefined)],
});

const OUT = process.env.OUT!;
const FILES = (process.env.FILES ?? "").split(",");
const done = new Set(existsSync(OUT) ? readFileSync(OUT, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).id) : []);
const num = (v: unknown) => Number(v);
function same(kind: string, rows: Record<string, unknown>[], expected: any): boolean {
  try {
    if (kind === "figure") { const v = Object.values(rows[0] ?? {})[0]; return rows.length === 1 && v !== null && Math.abs(num(v) - Number(expected)) <= 1e-3 * Math.max(1, Math.abs(Number(expected))); }
    if (kind === "groups") { const k = (a: unknown, b: unknown) => `${String(a)}|${Math.round(num(b) * 1000) / 1000}`; const g = new Set(rows.map((r) => { const v = Object.values(r); return k(v[0], v.at(-1)); })); const e = new Set((expected as [unknown, unknown][]).map(([a, b]) => k(a, b))); return g.size === e.size && [...g].every((x) => e.has(x)); }
    return JSON.stringify(rows.map((r) => String(Object.values(r)[0])).sort()) === JSON.stringify([...(expected as string[])].map(String).sort());
  } catch { return false; }
}
it("bench", async () => {
  const graphs = new Map<string, any>();
  for (const file of FILES) {
    for (const c of JSON.parse(readFileSync(file, "utf8")) as any[]) {
      if (done.has(c.id)) continue;
      if (!graphs.has(c.corpus)) { const engine = queryable(); graphs.set(c.corpus, { engine, graph: await attachFixture(c.corpus, engine) }); }
      const { engine, graph } = graphs.get(c.corpus);
      const r: any = { id: c.id, set: file.split("/").pop(), kind: c.kind };
      // Direct SQL, on its own input object (its own oracle cache).
      const dIn: AskInput = { question: c.question, graph, engine };
      let t = Date.now();
      try {
        const d = await runTask(direct, dIn, { model: model as any });
        r.dbg = { v: d.value, verdict: d.verdict }; r.direct = d.value.answer === "sql" ? (d.verdict.ok ? { outcome: "answer", rows: askSqlRows(dIn)!.rows.slice(0, 30), right: same(c.kind, askSqlRows(dIn)!.rows as any, c.expected), sql: d.value.sql } : { outcome: "failed" }) : { outcome: d.value.answer };
      } catch (e) { r.direct = { outcome: "error", err: String(e).slice(0, 200) }; }
      r.direct.ms = Date.now() - t;
      // Ask as the PR runs it: the reading, the oracles, then the SQL cross-check.
      const input: AskInput = { question: c.question, graph, engine };
      t = Date.now();
      try {
        // A question asked after another: the previous one's reading, as the chat passes it.
        if (c.after) {
          const before: AskInput = { question: c.after, graph, engine };
          const b = await runTask(askReading, before, { model: model as any });
          const read = b.verdict.ok ? specOf(b.value, graph) : undefined;
          if (read && "spec" in read) (input as any).previous = read.spec;
          r.previous = read && "spec" in read ? read.spec : null;
        }
        const p = await runTask(askReading, input, { model: model as any });
        r.reading = p.value;
        if (!p.verdict.ok && "decision" in p.verdict) r.outcome = "ask-way";
        else if (!p.verdict.ok) r.outcome = "failed";
        else if (p.value.answer === "ask" || p.value.answer === "none") r.outcome = p.value.answer;
        else {
          const read = specOf(p.value, graph);
          if (!("spec" in read)) r.outcome = "failed";
          else {
            const v = await verify(ask, read.spec, input);
            if (!v.ok) r.outcome = "decision" in v ? "ask-way" : "failed";
            else {
              const answer = askAnswer(read.spec, input, "a")!;
              const mine = await readAnswer(answer, answerRelation(answer.pattern, graph), { engine, graph });
              r.outcome = "answer"; r.rows = (mine.rows ?? []).slice(0, 30); r.right = same(c.kind, (mine.rows ?? []) as any, c.expected);
              r.msReading = Date.now() - t;
              const s = await runTask(askSql, input, { model: model as any }).catch(() => ({ verdict: { ok: false } }) as any);
              const ran = s.verdict.ok ? askSqlRows(input) : undefined;
              r.sql = (s as any).value?.sql; r.sqlSays = (s as any).value?.answer; r.agree = r.sqlSays === "sql" && ran !== undefined && !mine.truncated && sameRows(mine.rows ?? [], ran.rows);
            }
          }
        }
      } catch (e) { r.outcome = "error"; r.err = String(e).slice(0, 300); }
      r.ms = Date.now() - t; r.msReading ??= r.ms;
      appendFileSync(OUT, JSON.stringify(r) + "\n");
    }
  }
}, 14_400_000);
