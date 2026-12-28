// @vitest-environment node
import { Selection } from "@kanzo-tech/mosaic";
import type { Engine } from "@kanzo-tech/mosaic/engine";
import { QueryClient } from "@tanstack/react-query";
import { Problem } from "@kanzo-tech/shared";
import { type InferUIMessageChunk, type LanguageModel, wrapLanguageModel } from "ai";
import { beforeAll, describe, expect, it } from "vitest";
import { testDatabase, type TestDatabase } from "../testing/duckdb.js";
import { answering, asking } from "../testing/nobel.js";
import { PERSON, SNB } from "../testing/snb.js";
import { askEdit, askKeep, askTransport, readKept, type AskChatOptions, type AskMessage, type AskOutput, type AskWork } from "./ask-chat.js";
import { safeValidateUIMessages } from "ai";
import { ASK_PARTS } from "./ask-parts.js";
import { ask, type AskSpec } from "./ask.js";
import type { AskReading } from "./ask-reading.js";
import type { Oracle } from "../task/index.js";

type Chunk = InferUIMessageChunk<AskMessage>;

let db: TestDatabase;
beforeAll(async () => {
  db = await testDatabase();
});

const user = (id: string, text: string): AskMessage => ({ id, role: "user", parts: [{ type: "text", text }] });

/** One turn through the transport: every chunk it wrote. */
async function turn(
  options: AskChatOptions,
  messages: AskMessage[],
  page: { client?: QueryClient; signal?: AbortSignal } = {},
): Promise<Chunk[]> {
  const stream = await askTransport(() => options, page.client ?? new QueryClient()).sendMessages({
    trigger: "submit-message",
    chatId: "c",
    messageId: undefined,
    messages,
    abortSignal: page.signal ?? new AbortController().signal,
  });
  const chunks: Chunk[] = [];
  const reader = stream.getReader();
  for (let read = await reader.read(); !read.done; read = await reader.read()) chunks.push(read.value as Chunk);
  return chunks;
}

/** The second reading as the scripted model writes it: one statement over a type's table. */
const table = (type: string) => SNB.vertexTypes.find((t) => t.type === type)!.table;
const BY_GENDER = { answer: "sql" as const, sql: `SELECT gender, count(*) FROM ${table("Person")} GROUP BY 1` };

/** A reading as the scripted model writes it: a count of people unless it says otherwise. */
const reading = (r: Partial<AskReading>): AskReading => ({ reading: "", answer: "number", measure: { agg: "count", of: "Person" }, group: null, show: null, filters: [], top: null, ...r });
const BY_GENDER_READ = reading({ answer: "breakdown", group: "Person.gender" });
const WOMEN_READ = reading({ filters: [{ is: "Person.gender=female" }] });
const MEN_READ = reading({ filters: [{ is: "Person.gender=male" }] });

const textOf = (chunks: Chunk[]) => chunks.flatMap((c) => (c.type === "text-delta" ? [c.delta] : [])).join("");

describe("askTransport", () => {
  it("answers with the tile the Task's spec is, read on the page's engine, and words written from its rows", async () => {
    const byGender: AskSpec = { match: PERSON, show: { kind: "chart", type: "bar", x: "person.gender", y: { op: "count" } } };
    const model = answering(BY_GENDER_READ, BY_GENDER, { answer: "**7** men and **5** women." }) as LanguageModel;
    const chunks = await turn({ model, engine: db.engine, graph: SNB, selection: Selection.crossfilter() }, [user("1", "Men and women?")]);
    // One data part, written twice under one id: the answer as asked, then as read.
    const answers = chunks.filter((c) => c.type === "data-answer");
    expect(answers).toHaveLength(2);
    expect(answers[0]!.id).toBe(answers[1]!.id);
    expect(answers[0]).toMatchObject({ data: { answer: { pattern: PERSON, tile: { kind: "chart", x: "person.gender" } }, spec: byGender } });
    expect("rows" in answers[0]!.data).toBe(false);
    expect(answers[1]).toMatchObject({ data: { rows: [{ "person.gender": "female", Count: 5 }, { "person.gender": "male", Count: 7 }], unanswered: [] } });
    expect(chunks.some((c) => c.type.startsWith("tool-"))).toBe(false);
    expect(textOf(chunks)).toBe("**7** men and **5** women.");
    // The words go above the card: their part is opened before the answer's.
    expect(chunks.findIndex((c) => c.type === "text-start")).toBeLessThan(chunks.findIndex((c) => c.type === "data-answer"));
  });

  it("says a figure by its card alone, asking the model nothing more", async () => {
    // The spec and the second reading are scripted: a further call would be answered with the reading, and refused.
    const model = answering(WOMEN_READ, { answer: "sql" as const, sql: `SELECT count(*) FROM ${table("Person")} WHERE gender = 'female'` }) as LanguageModel;
    const chunks = await turn({ model, engine: db.engine, graph: SNB }, [user("1", "How many women?")]);
    expect(chunks.filter((c) => c.type === "data-answer").at(-1)).toMatchObject({ data: { rows: [{ Count: 5 }] } });
    expect(chunks.some((c) => c.type === "text-start")).toBe(false);
    const steps = chunks.filter((c) => c.type === "data-steps").at(-1)!.data as AskWork;
    expect(steps.steps.map((s) => s.id)).toEqual(["read", "write", "check", "run"]);
    expect(steps.ms).toEqual(expect.any(Number));
  });

  it("shows its steps as it goes — the question read, the query written and run with its SQL, the answer written", async () => {
    const model = answering(BY_GENDER_READ, BY_GENDER, { answer: "**7** men and **5** women." }) as LanguageModel;
    const steps = (await turn({ model, engine: db.engine, graph: SNB }, [user("1", "Men and women?")])).filter((c) => c.type === "data-steps");
    expect(new Set(steps.map((c) => c.id)).size).toBe(1);
    const last = steps.at(-1)!.data as AskWork;
    expect(last.steps.map((s) => [s.id, s.status])).toEqual([["read", "complete"], ["write", "complete"], ["check", "complete"], ["run", "complete"], ["answer", "complete"]]);
    expect(last.steps.find((s) => s.id === "run")).toMatchObject({ detail: "2 rows", sql: expect.stringMatching(/SELECT/i) });
    expect(last.steps.find((s) => s.id === "check")).toMatchObject({ detail: "Same rows", sql: expect.stringContaining(BY_GENDER.sql) });
    expect(last.ms).toEqual(expect.any(Number));
    // Under way, the step in hand is active and the turn has no time yet.
    expect(steps.some((c) => (c.data as AskWork).ms === undefined && (c.data as AskWork).steps.some((s) => s.status === "active"))).toBe(true);
  });

  it("writes the template's words when the model's cite a figure the rows do not hold", async () => {
    const model = answering(BY_GENDER_READ, BY_GENDER, { answer: "There are **9** women." }) as LanguageModel;
    const chunks = await turn({ model, engine: db.engine, graph: SNB }, [user("1", "Men and women?")]);
    expect(textOf(chunks)).toBe("Male leads with 7, then female with 5.");
    const last = chunks.filter((c) => c.type === "data-steps").at(-1)!.data as AskWork;
    expect(last.steps.find((s) => s.id === "answer")).toEqual({ id: "answer", status: "complete" });
  });

  it("writes the template's words when the model fails on them, the card already read", async () => {
    const scripted = answering(BY_GENDER_READ, BY_GENDER) as Exclude<LanguageModel, string>;
    let calls = 0;
    const model = wrapLanguageModel({
      model: scripted as Parameters<typeof wrapLanguageModel>[0]["model"],
      middleware: { specificationVersion: "v4", wrapGenerate: ({ doGenerate }) => (++calls > 2 ? Promise.reject(new Problem("llm/silent", "No answer", { after: 30_000 })) : doGenerate()) },
    });
    const chunks = await turn({ model, engine: db.engine, graph: SNB }, [user("1", "Men and women?")]);
    expect(textOf(chunks)).toBe("Male leads with 7, then female with 5.");
    expect(chunks.at(-1)).toMatchObject({ type: "finish" });
    expect((chunks.filter((c) => c.type === "data-steps").at(-1)!.data as AskWork).steps.find((s) => s.id === "answer")).toEqual({ id: "answer", status: "complete" });
  });

  it("keeps a turn's steps and not their SQL or counts", () => {
    const steps: AskWork = { steps: [{ id: "run", status: "complete", sql: "SELECT 'Alice'", detail: "1 row" }], ms: 900 };
    const message: AskMessage = { id: "a", role: "assistant", parts: [{ type: "data-steps", id: "s", data: steps }] };
    expect(askKeep(message.parts[0]!, message)).toEqual({ type: "data-steps", id: "s", data: { steps: [{ id: "run", status: "complete" }], ms: 900 } });
  });

  it("answers that it could not when the model's last spec is no pattern, and writes no spec the chat would refuse", async () => {
    const chunks = await turn({ model: answering(reading({ measure: { agg: "count", of: "Nobody" } })) as LanguageModel, engine: db.engine, graph: SNB }, [user("1", "How many people?")]);
    expect(chunks.some((c) => c.type === "data-ask")).toBe(false);
    expect(textOf(chunks)).toBe("I couldn't answer that over this data. Try asking it another way, or start from one of the suggestions.");
    const steps = chunks.filter((c) => c.type === "data-steps").at(-1)!.data as AskWork;
    expect(JSON.stringify(steps)).not.toMatch(/Element 1/);
    expect(chunks.at(-1)).toMatchObject({ type: "finish" });
  });

  it("words a bar chart's leading groups with Intl, ties named together, through its translations", async () => {
    // The model's words cite a figure the rows do not hold, so the sentence is the template's.
    const unheld = (read: AskReading, sql: string) => answering(read, { answer: "sql", sql }, { answer: "There are 99." }) as LanguageModel;
    const BY_BROWSER = `SELECT browserUsed, count(*) FROM ${table("Person")} GROUP BY 1`;
    const options: AskChatOptions = { model: unheld(reading({ answer: "breakdown", group: "Person.browserUsed" }), BY_BROWSER), engine: db.engine, graph: SNB };
    expect(textOf(await turn(options, [user("1", "People by browser?")]))).toBe("Firefox and Internet Explorer lead with 4, then Safari with 2.");
    const terse: AskChatOptions = { ...options, model: unheld(reading({ answer: "breakdown", group: "Person.browserUsed" }), BY_BROWSER), translations: { leading: (groups) => groups.map((g) => `${g.names} = ${g.value}`).join(" | ") } };
    expect(textOf(await turn(terse, [user("1", "People by browser?")]))).toBe("Firefox and Internet Explorer = 4 | Safari = 2");
    expect(textOf(await turn({ ...options, model: unheld(reading({ answer: "breakdown", measure: { agg: "count", of: "Post" }, group: "Post.length", filters: [{ field: "Post.length", op: ">=", value: "104" }, { field: "Post.length", op: "<=", value: "106" }] }), `SELECT length, count(*) FROM ${table("Post")} WHERE length BETWEEN 104 AND 106 GROUP BY 1`) }, [user("1", "?")]))).toBe("104 and 106 lead with 2.");
  });

  it("asks which reading was meant when the second reads other rows, and answers the one picked with no model", async () => {
    const men: AskSpec = { match: PERSON, where: [{ field: "person.gender", in: ["male"] }], show: { kind: "stat", measure: { op: "count" } } };
    const everyone = { answer: "sql" as const, sql: `SELECT count(*) FROM ${table("Person")}` };
    const options: AskChatOptions = { model: answering(MEN_READ, everyone) as LanguageModel, engine: db.engine, graph: SNB };
    const first = await turn(options, [user("1", "How many men?")]);
    expect(first.some((c) => c.type === "data-answer")).toBe(false);
    const asked = first.find((c) => c.type === "data-ask")!;
    expect(asked).toMatchObject({ data: { spec: men, decision: { id: "check", options: [{ id: "reading", label: "How many persons are there, where gender is male?", detail: "7" }, { id: `sql:${everyone.sql}`, detail: "12" }, { id: "neither" }] } } });
    const steps = first.filter((c) => c.type === "data-steps").at(-1)!.data as AskWork;
    expect(steps.steps.find((s) => s.id === "check")).toMatchObject({ sql: expect.stringContaining(everyone.sql), detail: "1 row" });

    const picked = await turn(options, [user("1", "How many men?"), { id: "2", role: "user", ...askEdit(men, { check: "reading" }) }]);
    expect([...picked].reverse().find((c) => c.type === "data-answer")).toMatchObject({ data: { rows: [{ Count: 7 }] } });
    const second = await turn(options, [user("1", "How many men?"), { id: "2", role: "user", ...askEdit(men, { check: `sql:${everyone.sql}` }) }]);
    expect(second.some((c) => c.type === "data-answer")).toBe(false);
    expect(textOf(second)).toMatch(/\| 12 \|/);
    const neither = await turn(options, [user("1", "How many men?"), { id: "2", role: "user", ...askEdit(men, { check: "neither" }) }]);
    expect(neither.some((c) => c.type === "data-answer")).toBe(false);
    expect(textOf(neither)).toMatch(/another way/);
  });

  it("asks, and answers nothing, when both readings agree on finding nothing", async () => {
    const never = reading({ filters: [{ field: "Person.birthday", op: ">=", value: "2100" }] });
    const sql = `SELECT count(*) FROM ${table("Person")} WHERE birthday >= DATE '2100-01-01'`;
    const chunks = await turn({ model: answering(never, { answer: "sql", sql }) as LanguageModel, engine: db.engine, graph: SNB }, [user("1", "How many people born after 2100?")]);
    expect(chunks.some((c) => c.type === "data-answer")).toBe(false);
    expect(chunks.find((c) => c.type === "data-ask")).toMatchObject({ data: { decision: { id: "check", question: expect.stringMatching(/find nothing/), options: [{ id: "reading", detail: "0" }, { detail: "0" }, { id: "neither" }] } } });
  });

  it("answers the first reading unchecked when the second says the data cannot answer, or that the question reads two ways", async () => {
    for (const [answer, why] of [["none", /found nothing/], ["ask", /two ways/]] as const) {
      const chunks = await turn({ model: answering(MEN_READ, { answer, sql: "" }) as LanguageModel, engine: db.engine, graph: SNB }, [user("1", "How many men?")]);
      expect([...chunks].reverse().find((c) => c.type === "data-answer")).toMatchObject({ data: { rows: [{ Count: 7 }] } });
      expect(textOf(chunks)).toMatch(/^Not checked: /);
      const steps = [...chunks].reverse().find((c) => c.type === "data-steps");
      expect(steps?.type === "data-steps" && steps.data.steps.find((s) => s.id === "check")?.detail).toMatch(why);
    }
  });

  it("writes only parts the chat reads back, every chunk of a turn that answers and of one that asks", async () => {
    const agreeing = answering(MEN_READ, { answer: "sql" as const, sql: `SELECT count(*) FROM ${table("Person")} WHERE gender = 'male'` }) as LanguageModel;
    const differing = answering(MEN_READ, { answer: "sql" as const, sql: `SELECT count(*) FROM ${table("Person")}` }) as LanguageModel;
    for (const model of [agreeing, differing]) {
      const chunks = await turn({ model, engine: db.engine, graph: SNB }, [user("1", "How many men?")]);
      // Each data chunk as the chat holds it, one assistant message apiece: what useChat validates as it streams.
      const parts = chunks.flatMap((c) => (c.type.startsWith("data-") ? [c as unknown as Record<string, unknown>] : []));
      expect(parts.some((p) => p.type === "data-steps" && JSON.stringify(p.data).includes('"check"'))).toBe(true);
      for (const part of parts) {
        const { type, id, data } = part;
        const messages = [user("1", "How many men?"), { id: "2", role: "assistant", parts: [{ type, ...(id === undefined ? {} : { id }), data }] }];
        const read = await safeValidateUIMessages<AskMessage>({ messages, dataSchemas: ASK_PARTS });
        expect(read.success ? true : String(read.error)).toBe(true);
      }
    }
  });

  it("never runs a second statement or a table function the second reading writes, and answers the first reading unchecked", async () => {
    const asked: string[] = [];
    const engine: Pick<Engine, "query"> = { query: (sql, options) => (asked.push(sql), db.engine.query(sql, options)) };
    for (const sql of [`SELECT 7; DROP TABLE ${table("Person")}`, "SELECT count(*) FROM read_csv('https://example.org/x.csv')"]) {
      asked.length = 0;
      const chunks = await turn({ model: answering(MEN_READ, { answer: "sql", sql }) as LanguageModel, engine, graph: SNB }, [user("1", "How many men?")]);
      expect(asked.some((q) => q.includes("DROP") || q.includes("read_csv"))).toBe(false);
      // A second reading that could not run checks nothing: no question with one option, but the
      // first reading's answer, said to be unchecked, and why in the steps.
      expect(chunks.some((c) => c.type === "data-ask" && "decision" in c.data && c.data.decision)).toBe(false);
      expect([...chunks].reverse().find((c) => c.type === "data-answer")).toMatchObject({ data: { rows: [{ Count: 7 }] } });
      expect(textOf(chunks)).toMatch(/^Not checked: /);
      const steps = [...chunks].reverse().find((c) => c.type === "data-steps");
      expect(steps?.type === "data-steps" && steps.data.steps.find((s) => s.id === "check")?.detail).toMatch(/^Not checked: /);
    }
  });

  it("asks a decision as a data part, and settles it by the option the reply picks, not by its words", async () => {
    // Ask's own oracles raise none; a Task's oracle may, and this one does.
    const men: AskSpec = { match: PERSON, where: [{ field: "person.gender", in: ["male"] }], show: { kind: "stat", measure: { op: "count" } } };
    const decision = { id: "scope", question: "Count whom?", options: [{ id: "all", label: "Everyone" }, { id: "adults", label: "Adults" }] };
    const oracles = ask.verify as Oracle<unknown, unknown>[];
    oracles.push(() => ({ decision }));
    try {
      const options: AskChatOptions = { model: answering(MEN_READ, { answer: "sql" as const, sql: `SELECT count(*) FROM ${table("Person")} WHERE gender = 'male'` }) as LanguageModel, engine: db.engine, graph: SNB };
      const first = await turn(options, [user("1", "How many men?")]);
      expect(first.find((c) => c.type === "data-ask")).toMatchObject({ data: { spec: men, decision } });
      expect(textOf(first)).toBe("");
      expect(first.some((c) => c.type === "data-answer")).toBe(false);

      const reply = { id: "3", role: "user" as const, ...askEdit(men, { scope: "adults" }) };
      const second = await turn(options, [user("1", "How many men?"), reply]);
      expect([...second].reverse().find((c) => c.type === "data-answer")).toMatchObject({ data: { rows: [{ Count: 7 }] } });
    } finally {
      oracles.pop();
    }
  });

  it("asks an edited spec as it is, with no model in between", async () => {
    const men: AskSpec = { match: PERSON, where: [{ field: "person.gender", in: ["male"] }], show: { kind: "stat", measure: { op: "count" } } };
    const model = asking(men);
    const chunks = await turn({ model: model as LanguageModel, engine: db.engine, graph: SNB }, [
      { id: "1", role: "user", ...askEdit(men) },
    ]);
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(chunks.find((c) => c.type === "data-answer" && "rows" in c.data)).toMatchObject({ data: { rows: [{ Count: 7 }], spec: men } });
  });

  it("reads an answer asked again under the same chips once, on the host's client", async () => {
    const men: AskSpec = { match: PERSON, where: [{ field: "person.gender", in: ["male"] }], show: { kind: "stat", measure: { op: "count" } } };
    const asked: string[] = [];
    const engine: Pick<Engine, "query"> = { query: (sql, options) => (asked.push(sql), db.engine.query(sql, options)) };
    const client = new QueryClient();
    const options: AskChatOptions = { model: asking(men) as LanguageModel, engine, graph: SNB };
    const edited = { id: "1", role: "user" as const, ...askEdit(men) };
    const first = await turn(options, [edited], { client });
    const second = await turn(options, [edited], { client });
    expect(asked).toHaveLength(1);
    for (const chunks of [first, second]) {
      expect(chunks.find((c) => c.type === "data-answer" && "rows" in c.data)).toMatchObject({ data: { rows: [{ Count: 7 }] } });
    }
  });

  it("ends the read with the chat's signal, keeps nothing of it, and reads again when asked again", async () => {
    const men: AskSpec = { match: PERSON, where: [{ field: "person.gender", in: ["male"] }], show: { kind: "stat", measure: { op: "count" } } };
    const signals: AbortSignal[] = [];
    let hold = true;
    const engine: Pick<Engine, "query"> = {
      query: (sql, options) => {
        signals.push(options.signal);
        if (!hold) return db.engine.query(sql, options);
        // A read that lands only when it is stopped: what a slow statement is to the chat.
        return new Promise((_, reject) => options.signal.addEventListener("abort", () => reject(options.signal.reason)));
      },
    };
    const client = new QueryClient();
    const options: AskChatOptions = { model: asking(men) as LanguageModel, engine, graph: SNB };
    const edited = { id: "1", role: "user" as const, ...askEdit(men) };
    const stop = new AbortController();
    const stopped = turn(options, [edited], { client, signal: stop.signal });
    await expect.poll(() => signals.length).toBe(1);
    stop.abort();
    const chunks = await stopped.catch(() => []);
    expect(signals[0]!.aborted).toBe(true);
    expect(chunks.some((c) => c.type === "data-answer" && "rows" in c.data)).toBe(false);

    hold = false;
    const again = await turn(options, [edited], { client });
    expect(signals).toHaveLength(2);
    expect(again.find((c) => c.type === "data-answer" && "rows" in c.data)).toMatchObject({ data: { rows: [{ Count: 7 }] } });
  });

  it("keeps the structure of an answer and none of its rows, and reads them again when the chat is loaded", async () => {
    const women: AskSpec = { match: PERSON, where: [{ field: "person.gender", in: ["female"] }], show: { kind: "stat", measure: { op: "count" } } };
    const model = answering(WOMEN_READ, { answer: "sql" as const, sql: `SELECT count(*) FROM ${table("Person")} WHERE gender = 'female'` }) as LanguageModel;
    const options: AskChatOptions = { model, engine: db.engine, graph: SNB };
    const client = new QueryClient();
    const chunks = await turn(options, [user("1", "How many women?")], { client });
    const read = chunks.filter((c) => c.type === "data-answer").at(-1)!;
    expect(read).toMatchObject({ data: { rows: [{ Count: 5 }] } });

    // Saved: the rows are gone, and what was asked is not.
    const message: AskMessage = { id: "a", role: "assistant", parts: [{ type: "data-answer", id: "x", data: (read as unknown as { data: AskOutput }).data }] };
    const stored = message.parts.map((p) => askKeep(p, message)!);
    const data = (stored[0] as unknown as { data: Record<string, unknown> }).data;
    expect("rows" in data).toBe(false);
    expect("truncated" in data).toBe(false);
    expect(data).toMatchObject({ spec: women, answer: { pattern: PERSON } });

    // Loaded: the rows come back from the engine, under the page as it is now.
    const loaded = (await readKept(JSON.parse(JSON.stringify([{ ...message, parts: stored }])), options, client, new AbortController().signal)) as AskMessage[];
    expect(loaded[0]!.parts[0]).toMatchObject({ type: "data-answer", data: { rows: [{ Count: 5 }], spec: women } });
  });
});
