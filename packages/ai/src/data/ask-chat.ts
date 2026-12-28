"use client";

import type { Graph } from "@kanzo-tech/graphar";
import { relationOf, type Selection } from "@kanzo-tech/mosaic";
import type { Engine } from "@kanzo-tech/mosaic/engine";
import { createUIMessageStream, type ChatTransport, type InferUIMessageChunk, type LanguageModel, type UIMessage } from "ai";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import * as React from "react";
import { useTransportChat, type AgentChat, type AgentChatOptions } from "../agent-chat.js";
import type { KeepPart } from "../kept-chat.js";
import { runTask, verify, type Decision, type Proposal, type Verdict } from "../task/index.js";
import { ask, askAnswer, answerRelation, fieldsOf, questionOf, type AskInput, type AskShown, type AskSpec } from "./ask.js";
import { answerSql, readAnswer, readAnswerQuery, type AnswerOutput, type QueryRow } from "./read.js";
import { askSql, askSqlRows, readSql, sameRows } from "./ask-sql.js";
import { askReading, specOf, WAY } from "./ask-reading.js";
import { explain } from "./explain.js";
import { ASK_PARTS } from "./ask-parts.js";
import type { Answer } from "./answer.js";

/**
 * **Ask, in a chat** — the Ask Task behind `useChat`. Each question is one run of the Task: the model
 * fills a spec, the graph matches its pattern, the oracles check it, and the answer is written into the
 * transcript as a `data-answer` part — once as it was asked, again once it is read on the page's
 * engine under its chips — which `Chat`'s `data` renderers hand to `AnswerCard`. A decision the Task
 * needs from the person is a `data-ask` part, drawn as a question; the pick comes back as the option's
 * id in the reply's own `data-ask` part, never parsed out of its words.
 *
 * **The reply says the answer in words, above its card**: the `explain` Task, asked of the rows the
 * query read, every figure it writes checked against them. A spec the person edited is read again with
 * no model, and its words are the template's (`answerSentence`), as they are when the model's words do
 * not hold. **The work is shown as it goes**, as a `data-steps` part: reading the question, writing the
 * query, running it — its SQL, the one the card reads — and writing the answer, each Task's state as
 * it enters it.
 */

/** Every word Ask's replies write. English by default. */
export interface AskChatTranslations {
  /**
   * The sentence after a chart: its leading groups, most first, each its labels (`Intl.ListFormat`
   * already joined them) and its value — *Physics leads with 230, then Chemistry with 200.*
   */
  leading: (groups: readonly { readonly names: string; readonly many: boolean; readonly value: string }[]) => string;
  /** The reply when no row answers, and the page has no filter to blame. */
  empty: string;
  /** The reply when no row answers under the page's filter — one of its chips, or one the answer's relation cannot answer. */
  hidden: string;
  /** The reply when a question could not be answered. What the oracles found is the model's to read, not the person's. */
  failed: string;
  /** A step's detail: how many rows the query read. */
  rows: (count: number) => string;
  /** A step's detail: the model was asked again, with what its first answer got wrong. */
  again: string;
  /** A step's detail: the second reading read the same rows. */
  same: string;
  /** The question when the two readings of a question read different rows. */
  differ: string;
  /** The option that answers neither reading: the person will ask it another way. */
  neither: string;
  /** The question when both readings find nothing: the person says whether that is what they asked. */
  nothing: string;
  /** The reply when the model reads the question two ways: the person says which. */
  unclear: string;
  /** The option that takes the second reading, the question read as SQL. */
  asSql: string;
  /**
   * Before an answer the second reading could not check — its SQL did not run, or there was none — so
   * the person reads it as the first reading alone, which is what it is.
   */
  unchecked: string;
  /** A step's detail: why the second reading checked nothing, the engine's words when it failed. */
  notChecked: (why: string) => string;
  /** Why, when the second reading read the question two ways. */
  secondAsks: string;
  /** Why, when the second reading said the data cannot answer it. */
  secondNone: string;
}

const ENGLISH: AskChatTranslations = {
  leading: ([first, ...rest]) =>
    first
      ? `${first.names.charAt(0).toUpperCase()}${first.names.slice(1)} ${first.many ? "lead" : "leads"} with ${first.value}${rest.map((g) => `, then ${g.names} with ${g.value}`).join("")}.`
      : "",
  empty: "No rows answer this.",
  hidden: "Nothing matches the page's filter.",
  failed: "I couldn't answer that over this data. Try asking it another way, or start from one of the suggestions.",
  rows: (count) => `${new Intl.NumberFormat(lang()).format(count)} row${count === 1 ? "" : "s"}`,
  again: "Took a second try",
  same: "Same rows",
  differ: "I read this question two ways and they give different answers. Which did you mean?",
  nothing: "Both ways I read this question find nothing, which may mean I misread it. Is one of these what you asked?",
  neither: "Neither: I'll ask it another way",
  unclear: "I can read this question more than one way. Could you say a little more about what you want to know?",
  asSql: "As the SQL in the steps reads it",
  unchecked: "Not checked: my second reading of this question failed, so this is my first reading alone.",
  notChecked: (why) => `Not checked: ${why}`,
  secondAsks: "the second reading read the question two ways",
  secondNone: "the second reading found nothing in the data to answer it",
};

/** What the page gives Ask: the model, the engine the answers are read on, and the data. */
export interface AskChatOptions {
  readonly model: LanguageModel;
  readonly engine: Pick<Engine, "query">;
  /** The data: what its types and properties are and hold is the graph's — `@kanzo-tech/graphar`'s `attach` answers it. */
  readonly graph: Graph;
  /** The page's crossfilter: an answer is read under it, and must reach the relations its chips are on. */
  readonly selection?: Selection;
  /** The words of its replies. */
  readonly translations?: Partial<AskChatTranslations>;
}

/**
 * One turn of Ask, beside its answer: the spec it was read from, the decision it asks the person when
 * it asks one — and, in a reply, the options the person picked, by the decision's id.
 */
export interface AskTurn {
  readonly spec: AskSpec;
  readonly decision?: Decision;
  readonly decided?: Readonly<Record<string, string>>;
}

/** One step of a turn's work, as `AskWork` draws it. */
export interface AskStep {
  readonly id: "read" | "write" | "check" | "run" | "answer";
  readonly status: "active" | "complete";
  /** How it went, in a few words: how many rows the query read, a second attempt, why the words are the template's. */
  readonly detail?: string;
  /** The SQL, for `run`: the statement the answer's card reads; for `check`, the second reading's. */
  readonly sql?: string;
}

/** A turn's steps, in order, and once it is done how long it took, in milliseconds. */
export interface AskWork {
  readonly steps: readonly AskStep[];
  readonly ms?: number;
}

/** What a `data-answer` part holds: the answer and its read, and the spec it was read from — what its chips edit. */
export type AskOutput = AnswerOutput & { readonly spec: AskSpec };

/**
 * Ask's messages: an `answer` data part `AnswerCard` draws, and the turn as an `ask` data part. A
 * person's message may carry an `ask` part too — a spec they edited with `AskChips`, or a decision
 * they answered — which is asked as it is, with no model in between.
 */
export type AskMessage = UIMessage<never, { ask: AskTurn; answer: AskOutput; steps: AskWork }>;

/**
 * The message a spec is asked as: its words, and the spec itself — `chat.sendMessage(askEdit(spec))`.
 * `decided` answers the turn's decision: `askEdit(turn.spec, { [decision.id]: option.id })`.
 */
export function askEdit(spec: AskSpec, decided?: Readonly<Record<string, string>>): Pick<AskMessage, "parts"> {
  return { parts: [{ type: "text", text: questionOf(spec) }, { type: "data-ask", data: decided ? { spec, decided } : { spec } }] };
}

/**
 * The decision the two readings raise when they differ, its option that takes neither, and the prefix
 * of the option that takes the second reading — its id the statement itself, which the reply carries back.
 */
const CHECK = "check";
const NEITHER = "neither";
const SQL_OPTION = "sql:";

/** Whether rows read nothing: none at all, or every value in them empty or zero — a count of nothing. */
const isNothing = (rows: readonly QueryRow[]) => rows.every((row) => Object.values(row).every((v) => v === null || v === undefined || Number(v) === 0 || v === ""));

/** What a reading read, in a few words: a figure itself, or how many rows. */
const saidOf = (rows: readonly QueryRow[], t: AskChatTranslations) => {
  const only = rows.length === 1 ? Object.values(rows[0]!) : [];
  return only.length === 1 ? (typeof only[0] === "number" ? new Intl.NumberFormat(lang()).format(only[0]) : String(only[0])) : t.rows(rows.length);
};

/** How many of the second reading's rows its reply writes. */
const TABLE_ROWS = 20;

/** Rows as a Markdown table — the reply to the second reading, which has no card — its first {@link TABLE_ROWS}. */
const tableOf = (rows: readonly QueryRow[]) => {
  if (rows.length === 0) return "";
  const columns = Object.keys(rows[0]!);
  // A cell holds one line, its backslashes and its bars escaped, so a value cannot close or break the table.
  const cell = (value: unknown) => String(value ?? "").replace(/[\\|]/g, "\\$&").replace(/\s*\n\s*/g, " ");
  return [
    `| ${columns.map(cell).join(" | ")} |`,
    `| ${columns.map(() => "---").join(" | ")} |`,
    ...rows.slice(0, TABLE_ROWS).map((row) => `| ${columns.map((c) => cell(row[c])).join(" | ")} |`),
    ...(rows.length > TABLE_ROWS ? [`\n…${rows.length - TABLE_ROWS} more`] : []),
  ].join("\n");
};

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

const textOf = (message: AskMessage | undefined) =>
  (message?.parts ?? []).map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();

const turnOf = (message: AskMessage | undefined): AskTurn | undefined =>
  message?.parts.flatMap((p) => (p.type === "data-ask" ? [p.data] : [])).at(-1);

/** The page's language: `<html lang>`, as every word the library writes reads it. */
const lang = () => (typeof document === "undefined" ? undefined : document.documentElement.lang || undefined);

/** How many of a bar chart's leading groups the sentence names. */
const LEADING = 2;

/**
 * **The sentence after an answer — a minimal template, of `Intl` and the data's own words.** The
 * For a chart of a measure by x, its leading groups — the bars of one value,
 * named together with `Intl.ListFormat` — each with its value through `Intl.NumberFormat`: *Univ. of
 * California leads with 12, then Harvard University and MIT with 9.* Its words are `translations`'
 * `leading`, English by default. Nothing for a figure, a table or a plot of rows, which
 * the card says alone — the number in words above its card is the answer said twice. `design/tasks#the-sentence-after-a-chart-is-a-minimal-template`.
 */
export function answerSentence(output: AnswerOutput, translations: AskChatTranslations = ENGLISH): string {
  const t = translations;
  const rows = output.rows ?? [];
  if ((output.unanswered ?? []).length > 0) return t.hidden;
  if (rows.length === 0) return (output.under ?? []).length > 0 ? t.hidden : t.empty;
  const numbers = new Intl.NumberFormat(lang());
  const word = (value: unknown) => (typeof value === "number" ? numbers.format(value) : String(value));
  const tile = output.answer.tile;
  // A figure is the card's to say: the same number in words above it is the answer twice.
  if (tile.kind === "stat") return "";
  if (tile.kind !== "chart" || tile.type === "dot" || tile.type === "regression" || tile.color !== undefined) return "";
  const measure = (row: QueryRow) => Number(Object.values(row).at(-1));
  const groups = new Map<number, string[]>();
  for (const row of [...rows].sort((a, b) => measure(b) - measure(a))) {
    const value = measure(row);
    if (!groups.has(value) && groups.size === LEADING) break;
    groups.set(value, [...(groups.get(value) ?? []), word(row[tile.x])]);
  }
  const list = new Intl.ListFormat(lang(), { type: "conjunction" });
  return t.leading([...groups].map(([value, labels]) => ({ names: list.format(labels), many: labels.length > 1, value: word(value) })));
}

function write(writer: { write: (chunk: InferUIMessageChunk<AskMessage>) => void }, text: string) {
  if (!text) return;
  const id = `t${Math.random().toString(36).slice(2, 8)}`;
  writer.write({ type: "text-start", id });
  writer.write({ type: "text-delta", id, delta: text });
  writer.write({ type: "text-end", id });
}

/**
 * The transport: one Ask turn per message, its options read anew each time — the page changes. Each
 * answer is read as a query on `client`, the host's (`design/reads`).
 */
export function askTransport(
  options: () => AskChatOptions,
  client: QueryClient,
  onError?: (value: unknown) => string,
): ChatTransport<AskMessage> {
  return {
    reconnectToStream: async () => null,
    sendMessages: async ({ messages, abortSignal }) =>
      createUIMessageStream<AskMessage>({
        onError,
        execute: async ({ writer }) => {
          const { model, engine, graph, selection, translations } = options();
          const t = { ...ENGLISH, ...translations };
          const question = textOf(messages.at(-1));
          const before = turnOf([...messages].reverse().find((m) => m.role === "assistant"));
          const input: AskInput = { question, graph, engine, under: underOf(selection), previous: before?.spec };
          writer.write({ type: "start" });

          // The steps, rewritten in place (one part, by id) as each one starts and ends.
          const started = Date.now();
          const stepsId = `steps-${Math.random().toString(36).slice(2, 10)}`;
          let steps: AskStep[] = [];
          const step = (next: AskStep, done = false) => {
            steps = [...steps.filter((s) => s.id !== next.id), next];
            writer.write({ type: "data-steps", id: stepsId, data: done ? { steps, ms: Date.now() - started } : { steps } });
          };
          const finish = () => writer.write({ type: "data-steps", id: stepsId, data: { steps, ms: Date.now() - started } });

          // A spec the person edited, or a decision they answered, is checked as the model's would be
          // and never sent to it; an answered decision is settled as the option they picked.
          const sent = turnOf(messages.at(-1));
          let spec: AskSpec;
          let verdict: Verdict;
          if (sent) {
            // A way the person picked is the spec its option holds.
            const way = sent.decided?.[WAY];
            spec = way ? (JSON.parse(way) as AskSpec) : sent.spec;
            const decide = Object.fromEntries(Object.entries(sent.decided ?? {}).map(([id, option]) => [id, { assume: option }]));
            verdict = await verify({ ...ask, decide: { ...ask.decide, ...decide } }, spec, input);
          } else {
            const proposal = await runTask(askReading, input, {
              model,
              signal: abortSignal,
              onState: (state) => {
                if (state === "linking") step({ id: "read", status: "active" });
                if (state === "drafting") {
                  step({ id: "read", status: "complete" });
                  step({ id: "write", status: "active" });
                }
                if (state === "repairing") step({ id: "write", status: "active", detail: t.again });
              },
            });
            step({ id: "write", status: "complete", ...(proposal.attempts > 1 ? { detail: t.again } : {}) });
            const reading = proposal.value;
            // The model said the question has two readings, or none over this data: said, and nothing read.
            if (proposal.verdict.ok && (reading.answer === "ask" || reading.answer === "none")) {
              write(writer, reading.answer === "ask" ? t.unclear : t.failed);
              finish();
              writer.write({ type: "finish" });
              return;
            }
            const read = proposal.verdict.ok || "decision" in proposal.verdict ? specOf(reading, graph) : undefined;
            // What the model read the question as, in the steps: the one place a refused or unchecked answer says what it was.
            const as = read && "spec" in read ? questionOf(read.spec) : read && "ways" in read ? questionOf(read.ways[0]!) : undefined;
            if (as) step({ id: "write", status: "complete", detail: proposal.attempts > 1 ? `${as} · ${t.again}` : as });
            if (read && "ways" in read) {
              spec = read.ways[0]!;
              verdict = proposal.verdict;
            } else if (read && "spec" in read) {
              spec = read.spec;
              verdict = await verify(ask, spec, input);
            } else {
              write(writer, t.failed);
              finish();
              writer.write({ type: "finish" });
              return;
            }
          }
          // A spec is written into the transcript only as one its part reads back: the model's last
          // attempt may not be a pattern at all, and a part the chat refuses ends the turn as an error.
          const legible = (turn: AskTurn) => !("issues" in ASK_PARTS.ask["~standard"].validate(turn));
          if (!verdict.ok && "decision" in verdict) {
            writer.write({ type: "data-ask", data: { spec, decision: verdict.decision } });
            if (steps.length) finish();
            writer.write({ type: "finish" });
            return;
          }
          if (!verdict.ok) {
            if (legible({ spec })) writer.write({ type: "data-ask", data: { spec } });
            // The person reads that it could not. What the oracles found is worded for the model, and
            // stays with it: the steps say only what was done.
            write(writer, t.failed);
            if (steps.length) finish();
            writer.write({ type: "finish" });
            return;
          }

          // The person said the reading was neither of theirs: nothing is read, and they ask again.
          if (sent?.decided?.[CHECK] === NEITHER) {
            write(writer, t.failed);
            writer.write({ type: "finish" });
            return;
          }

          // The person picked the second reading: its statement is read again, and its rows are the answer.
          const picked = sent?.decided?.[CHECK];
          if (picked?.startsWith(SQL_OPTION)) {
            const statement = picked.slice(SQL_OPTION.length);
            step({ id: "run", status: "active", sql: statement });
            const read = await readSql(statement, input);
            if ("refused" in read) {
              step({ id: "run", status: "complete", sql: statement });
              write(writer, t.failed);
            } else {
              step({ id: "run", status: "complete", sql: read.sql, detail: t.rows(read.rows.length) });
              write(writer, tableOf(read.rows));
            }
            finish();
            writer.write({ type: "finish" });
            return;
          }

          const id = `ask-${Math.random().toString(36).slice(2, 10)}`;
          const answer = askAnswer(spec, input, id)!;
          const about = answerRelation(answer.pattern, graph);

          // The second reading (`askSql`): an answer the model wrote is given only when the same
          // question as SQL reads the same rows, both read without the page's chips. A second reading
          // that could not be read — its SQL did not run after its repairs, or the call failed — checks
          // nothing, and the answer is given as the first reading alone, said so. Measured with
          // Qwen3-4B on WebGPU (WebLLM 0.2.89, the eval's 36 cases at fcd4325): 10 of 36 turns asked the
          // person to confirm a lone first reading against no second one, which is no choice at all.
          // *What would reverse it:* a model whose SQL runs nearly always, so that a failure to run
          // is itself the sign of a misread question.
          let unchecked = false;
          if (!sent) {
            step({ id: "check", status: "active" });
            const other = await runTask(askSql, input, { model, signal: abortSignal }).catch((error: unknown) => {
              if (abortSignal?.aborted) throw error;
              return error instanceof Error ? error : new Error(String(error));
            });
            const ran = other instanceof Error ? undefined : other;
            // A second reading that says the data cannot answer, or that the question reads two ways,
            // is not obeyed either: it is a reading that read nothing, so it checks nothing. Measured
            // with Qwen3-4B on WebGPU at 4b35be7 (the eval's 36): it said so 7 times, and the first
            // reading was right in at least 4 of them ("How many Nobel prizes have been awarded?"
            // among them) and wrong in 2, one of them the case the refusal is for. The first reading
            // keeps its own "none" and "ask", which stop the turn before this. *What would reverse
            // it:* a second reading whose refusals are right more often than the first's answers.
            const dissent = ran?.verdict.ok && ran.value.answer !== "sql" ? ran.value.answer : undefined;
            const read = ran?.verdict.ok && !dissent ? askSqlRows(input) : undefined;
            if (read === undefined) {
              // Why it checked nothing, in the steps: what the second reading said, the engine's words for its last statement, or the call's.
              const finding = ran && !ran.verdict.ok && "findings" in ran.verdict ? ran.verdict.findings[0]?.message : undefined;
              const why = dissent ? (dissent === "ask" ? t.secondAsks : t.secondNone) : (finding ?? (other instanceof Error ? other.message : "no answer"));
              step({ id: "check", status: "complete", ...(ran?.value.sql ? { sql: ran.value.sql } : {}), detail: t.notChecked(why.split("\n")[0]!.slice(0, 200)) });
              unchecked = true;
            } else {
              const mine = await readAnswer(answer, about, { engine, graph, signal: abortSignal });
              const agree = !mine.truncated && sameRows(mine.rows ?? [], read.rows);
              // Two readings that both find nothing agree by default, not by evidence: any two wrong
              // conditions read nothing alike. *Economic Sciences awards in 2001* read 0 both ways, one
              // with a filter nobody asked for and one joining the wrong tables, where the answer was 3.
              const nothing = agree && isNothing(mine.rows ?? []);
              step({ id: "check", status: "complete", sql: read.sql, detail: agree ? t.same : t.rows(read.rows.length) });
              if (!agree || nothing) {
                // Both readings, each with what it read, so the person sees how they differ: the
                // first answered as its card, the second as its rows.
                const decision: Decision = {
                  id: CHECK,
                  question: nothing ? t.nothing : t.differ,
                  options: [
                    { id: "reading", label: questionOf(spec), detail: saidOf(mine.rows ?? [], t) },
                    { id: `${SQL_OPTION}${ran!.value.sql}`, label: t.asSql, detail: saidOf(read.rows, t) },
                    { id: NEITHER, label: t.neither },
                  ],
                };
                writer.write({ type: "data-ask", data: { spec, decision } });
                finish();
                writer.write({ type: "finish" });
                return;
              }
            }
          }

          const sql = answerSql(answer, about, { graph, selection });
          step({ id: "run", status: "active", sql });
          // A figure is said by its card alone; any other answer is told in words above its card, their
          // part opened now and written once the rows are read.
          const figure = answer.tile.kind === "stat";
          const words = `w${Math.random().toString(36).slice(2, 8)}`;
          if (!figure) writer.write({ type: "text-start", id: words });
          writer.write({ type: "data-answer", id, data: { answer, spec } });
          const output = await readAnswerQuery(client, answer, about, { engine, graph, selection, signal: abortSignal });
          writer.write({ type: "data-answer", id, data: { ...output, spec } });
          writer.write({ type: "data-ask", data: { spec } });
          step({ id: "run", status: "complete", sql, detail: t.rows(output.rows?.length ?? 0) });

          let text = answerSentence(output, t);
          if (unchecked) text = text ? `${t.unchecked}\n\n${text}` : t.unchecked;
          const rows = output.rows ?? [];
          // In words when a person asked and there is something to tell: a chip's re-read asks no model.
          if (figure) {
            finish();
            write(writer, text);
            writer.write({ type: "finish" });
            return;
          }
          if (!sent && rows.length > 0 && (output.unanswered ?? []).length === 0) {
            step({ id: "answer", status: "active" });
            // The rows are read and the card drawn: a model that fails here — no answer in time, say — costs
            // the words, not the turn. A stop is the person's, and ends it.
            const said = await runTask(explain, { question, read: questionOf(spec), rows, truncated: output.truncated }, { model, signal: abortSignal }).catch((error: unknown) => {
              if (abortSignal?.aborted) throw error;
              return undefined;
            });
            if (said?.verdict.ok) {
              text = unchecked ? `${t.unchecked}\n\n${said.value.answer.trim()}` : said.value.answer.trim();
              step({ id: "answer", status: "complete" }, true);
            } else {
              // The template's words stand: nothing the person needs to read about.
              step({ id: "answer", status: "complete" }, true);
            }
          } else {
            finish();
          }
          if (text) writer.write({ type: "text-delta", id: words, delta: text });
          writer.write({ type: "text-end", id: words });
          writer.write({ type: "finish" });
        },
      }),
  };
}

/**
 * **What a kept Ask chat stores: the questions, not the data.** An answer's `rows` (and the cap's
 * `truncated`) are cut from its part — the spec, the answer's tile and the clauses it was read under
 * stay — so a stored transcript holds what was asked and never what the data answered. A `data-steps`
 * part keeps its steps without their SQL, which holds the page's chips as literals, or their counts. It is
 * `useAskChat`'s default `keep`; the rows come back when the chat is loaded ({@link readKept}).
 */
export const askKeep: KeepPart<AskMessage> = (part) => {
  if (part.type === "data-steps") return { ...part, data: { ...part.data, steps: part.data.steps.map(({ id, status }) => ({ id, status })) } };
  if (part.type !== "data-answer") return part;
  const rest = { ...part.data };
  delete rest.rows;
  delete rest.truncated;
  return { ...part, data: rest };
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/**
 * **A stored Ask chat, with its answers read again.** Each `data-answer` part without `rows` — as
 * {@link askKeep} stores it — is read on the page's engine, under the page's chips as it is now
 * (`readAnswerQuery`). What `stored` is, is untrusted: a part that does not validate is left as it is,
 * for the chat's own validation to refuse. A read that fails fails the load, with what it threw.
 */
export async function readKept(stored: unknown, options: AskChatOptions, client: QueryClient, signal: AbortSignal): Promise<unknown> {
  if (!Array.isArray(stored)) return stored;
  const { engine, graph, selection } = options;
  const again = async (part: unknown) => {
    if (!isObject(part) || part.type !== "data-answer") return part;
    const checked = await ASK_PARTS.answer["~standard"].validate(part.data);
    if (checked.issues || checked.value.rows !== undefined) return part;
    const { answer, spec } = checked.value;
    const output = await readAnswerQuery(client, answer as Answer, answerRelation(answer.pattern, graph), { engine, graph, selection, signal });
    return { ...part, data: { ...output, spec } };
  };
  return Promise.all(
    stored.map(async (message) => (isObject(message) && Array.isArray(message.parts) ? { ...message, parts: await Promise.all(message.parts.map(again)) } : message)),
  );
}

/**
 * A chat with Ask over the page: `Chat` draws it, and each `answer` part is an `AnswerCard`. Its reads
 * are queries on the host's `QueryClient`, so it needs a `QueryClientProvider` above it. Given `id`,
 * `load` and `save`, it is kept, its parts validated with Ask's own schemas — and what is kept is
 * structure only: `keep` defaults to {@link askKeep}, and a loaded chat's answers are read again.
 */
export function useAskChat(options: AskChatOptions, chat?: AgentChatOptions<AskMessage>): AgentChat<AskMessage> {
  const client = useQueryClient();
  const latest = React.useRef(options);
  latest.current = options;
  // Ask's parts are read through their own schemas — as they stream, and as a kept chat is loaded.
  const kept = {
    ...chat,
    dataPartSchemas: ASK_PARTS,
    ...(chat?.load && {
      keep: chat.keep ?? askKeep,
      load: async (id: string, read: { signal: AbortSignal }) => readKept(await chat.load!(id, read), latest.current, client, read.signal),
    }),
  } as AgentChatOptions<AskMessage>;
  return useTransportChat((onError) => askTransport(() => latest.current, client, onError), kept);
}

/**
 * **Questions to start from, read off the graph's schema** — no model: a type's count, a type by one of
 * its categories, a type across an edge by a category of what it reaches, taken in turn so the first
 * few differ, each checked by Ask's oracles as a typed question's is. `Chat` takes them as they are and
 * sends each one's spec with `askEdit`, so a pill is asked as the spec that was checked.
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
  options: Pick<AskChatOptions, "graph" | "selection"> & Pick<AskInput, "engine"> & { readonly count?: number },
): Promise<Proposal<AskSpec>[]> {
  const { engine, graph, selection, count = 4 } = options;
  const input: AskInput = { question: "", graph, engine, under: underOf(selection) };
  const offered: Proposal<AskSpec>[] = [];
  // Under a filter, only a question about a filtered type: *How many posts are there?* under a chip
  // on comments counts the posts those comments reach, which its words do not say.
  const filtered = (spec: AskSpec) =>
    (input.under ?? []).every((types) => spec.match.some((m) => "type" in m && types.includes(m.type)));
  for (const [n, value] of startsOf(graph).entries()) {
    if (offered.length === count) break;
    if (!filtered(value)) continue;
    const verdict = await verify(ask, value, input);
    if (verdict.ok) offered.push({ id: `ask-${n}`, task: ask.name, value, target: { add: "" }, verdict, attempts: 0 });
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
