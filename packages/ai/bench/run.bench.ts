/* eslint-disable @typescript-eslint/no-explicit-any -- a bench, not the package: the model adapter speaks llama.cpp's JSON as it comes. */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { it } from "vitest";
import { attachFixture, queryable } from "@kanzo-tech/fixtures";
import { jsonGrammar } from "../../llm/src/json-grammar.js";
import { runTask } from "../src/task/index.js";
import { ask, askAnswer, answerRelation, type AskInput } from "../src/data/ask.js";
import { readAnswer } from "../src/data/read.js";
import { verify } from "../src/task/index.js";
import { wordsSpec } from "./words.js";

const URL = process.env.BENCH_URL ?? "http://localhost:8088/v1/chat/completions";
const LABEL = process.env.BENCH_LABEL ?? "qwen3-4b-q4km-cpu";
const OUT = new globalThis.URL(`./results-${LABEL}.jsonl`, import.meta.url).pathname;
const ONLY = process.env.BENCH_ONLY?.split(",");

interface Case { corpus: string; id: string; question: string; kind: "figure" | "groups" | "list"; expected: unknown; tests: string }
// A run is resumable: a case already in its results file is not asked again.
const DONE = new Set(existsSync(OUT) ? readFileSync(OUT, "utf8").split("\n").filter(Boolean).map((l) => (JSON.parse(l) as { id: string }).id) : []);
const CASES = (JSON.parse(readFileSync(new globalThis.URL(process.env.BENCH_FILE ?? "./bench.json", import.meta.url), "utf8")) as Case[]).filter((c) => (!ONLY || ONLY.includes(c.id)) && !DONE.has(c.id));

/** The model, as WebLLM is asked: the call's JSON schema as `jsonGrammar`'s EBNF, every token held to it. */
const model = {
  specificationVersion: "v4",
  provider: "llama.cpp",
  modelId: LABEL,
  supportedUrls: {},
  async doGenerate(options: any) {
    const messages = options.prompt.flatMap((m: any) => {
      const content = typeof m.content === "string" ? m.content : m.content.map((p: any) => ("text" in p ? p.text : "")).join("");
      return ["system", "user", "assistant"].includes(m.role) ? [{ role: m.role, content }] : [];
    });
    const grammar = options.providerOptions?.kanzo?.grammar ?? (options.responseFormat?.schema ? jsonGrammar(options.responseFormat.schema) : undefined);
    // llama.cpp's GBNF has no `\-` in a class: the same character, by its code.
    let gbnf = grammar?.replace(/\\-/g, "\\x2D");
    // BENCH_ALT: the pattern's array held to vertex, edge, vertex… in the grammar itself — what the
    // `ask/alternate` oracle otherwise asks for after the fact.
    if (process.env.BENCH_ALT && gbnf) {
      gbnf = gbnf.replace(/^(r\d+) ::= "\[" "\\n {6}" \((r\d+) \| (r\d+)\) {2}\("," "\\n {6}" \(r\d+ \| r\d+\)\)\* "\\n {4}" "\]"$/m, (_m, name, vertex, edge) =>
        `${name} ::= "[" "\\n      " ${vertex} ("," "\\n      " ${edge} "," "\\n      " ${vertex})* "\\n    " "]"`);
    }
    // BENCH_NOTHINK: Qwen3's own non-thinking turn — an empty <think> block before the answer, as its
    // template writes it with enable_thinking false — rather than an answer where a thought should be.
    const nothink = Boolean(process.env.BENCH_NOTHINK);
    const prompt = messages.map((m: any) => `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`).join("") + "<|im_start|>assistant\n<think>\n\n</think>\n\n";
    const sampling = { grammar: gbnf, temperature: Number(process.env.BENCH_T ?? 0.6), top_p: 0.95, top_k: 20, max_tokens: 1200, seed: Math.floor(Math.random() * 1e9) };
    const response = await fetch(nothink ? URL.replace("chat/completions", "completions") : URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(nothink ? { prompt, ...sampling, stop: ["<|im_end|>"] } : { messages, ...sampling }),
      signal: options.abortSignal,
    });
    if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
    const body = (await response.json()) as any;
    const text = (nothink ? body.choices[0].text : body.choices[0].message.content) ?? "";
    if (process.env.BENCH_DUMP) appendFileSync(process.env.BENCH_DUMP, JSON.stringify({ messages, grammar: gbnf, text, usage: body.usage }) + "\n");
    return {
      content: [{ type: "text", text }],
      finishReason: { unified: body.choices[0].finish_reason === "length" ? "length" : "stop", raw: body.choices[0].finish_reason },
      usage: { inputTokens: { total: body.usage?.prompt_tokens }, outputTokens: { total: body.usage?.completion_tokens } },
      warnings: [],
    };
  },
  async doStream() {
    throw new Error("not streamed");
  },
};

const engine = queryable();
const graphs = new Map<string, Awaited<ReturnType<typeof attachFixture>>>();

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

function score(c: Case, rows: Record<string, unknown>[]): { ok: boolean; why?: string } {
  if (c.kind === "figure") {
    const got = rows.length === 1 ? Object.values(rows[0]!).filter((v) => typeof v === "number" || typeof v === "bigint").map(Number) : [];
    return got.includes(Number(c.expected)) ? { ok: true } : { ok: false, why: `figure ${JSON.stringify(rows.slice(0, 3))}` };
  }
  if (c.kind === "groups") {
    const want = c.expected as [string, number][];
    const has = (label: string, n: number) =>
      rows.some((r) => Object.values(r).some((v) => norm(v) === norm(label)) && Object.values(r).some((v) => Number(v) === n));
    const miss = want.filter(([l, n]) => !has(l, n));
    return miss.length === 0 ? { ok: true } : { ok: false, why: `missing ${JSON.stringify(miss)} in ${JSON.stringify(rows.slice(0, 4))}` };
  }
  const want = c.expected as string[];
  const cells = new Set(rows.flatMap((r) => Object.values(r).map(norm)));
  const miss = want.filter((w) => !cells.has(norm(w)));
  if (miss.length > 0) return { ok: false, why: `missing ${miss.length}/${want.length}: ${JSON.stringify(miss.slice(0, 3))}; rows ${JSON.stringify(rows.slice(0, 2))}` };
  return rows.length === want.length ? { ok: true } : { ok: false, why: `${rows.length} rows, want ${want.length}` };
}

for (const c of CASES) {
  it(c.id, { timeout: 15 * 60_000 }, async () => {
    if (!graphs.has(c.corpus)) graphs.set(c.corpus, await attachFixture(c.corpus as "nobel", engine));
    const graph = graphs.get(c.corpus)!;
    const input: AskInput = { question: c.question, graph, engine };
    const start = performance.now();
    let line: Record<string, unknown>;
    try {
      const proposal = process.env.BENCH_WORDS
        ? await (async () => {
            const value = await wordsSpec(c.question, graph, engine);
            if (!value) return { value: null, attempts: 0, verdict: { ok: false, findings: [{ rule: { id: "words/none" }, message: "no spec from the words" }] } };
            return { value, attempts: 0, verdict: await verify(ask, value, input) };
          })()
        : await runTask(ask, input, { model: model as never });
      const ms = Math.round(performance.now() - start);
      if (!proposal.verdict.ok) {
        const findings = "findings" in proposal.verdict ? proposal.verdict.findings.map((f) => `${f.rule.id}: ${f.message}`) : ["decision"];
        line = { id: c.id, ok: false, stage: "refused", ms, attempts: proposal.attempts, spec: proposal.value, findings };
      } else {
        const answer = askAnswer(proposal.value, input, "bench")!;
        const output = await readAnswer(answer, answerRelation(answer.pattern, graph), { engine, graph });
        const s = score(c, output.rows as Record<string, unknown>[]);
        line = { id: c.id, ok: s.ok, stage: s.ok ? "right" : "wrong", why: s.why, ms, attempts: proposal.attempts, spec: proposal.value };
      }
    } catch (error) {
      line = { id: c.id, ok: false, stage: "threw", ms: Math.round(performance.now() - start), error: String(error) };
    }
    appendFileSync(OUT, `${JSON.stringify({ ...line, corpus: c.corpus, kind: c.kind, question: c.question })}\n`);
    console.log(line.ok ? "✓" : "✗", c.id, line.ms, line.stage, (line as any).why ?? (line as any).findings ?? (line as any).error ?? "");
  });
}
