import type { Finding } from "@kanzo-tech/ui";
import { jsonSchema } from "ai";
import { defineTask } from "../task/index.js";
import type { QueryRow } from "./read.js";

/**
 * **The answer in words, as a Task** — `design/tasks`: once Ask's query has run, the model writes a
 * sentence or three answering the question from the rows it read, and the oracle checks that every
 * figure it wrote is one the rows hold. The rows are the only facts it is given, so what it cannot
 * know from them — a *why* — it says the data does not say. Asked only of a question the person typed:
 * a spec they edited with a chip is read again with no model, and its sentence is the template's.
 */

export interface ExplainInput {
  /** The person's question, in their words. */
  readonly question: string;
  /** What the query read, as a question: `questionOf(spec)`. */
  readonly read: string;
  /** The rows it read, as the answer's card holds them. */
  readonly rows: readonly QueryRow[];
  /** The cap cut the rows short: these are the first. */
  readonly truncated?: boolean;
}

/** How many rows the model is shown: a tile's answer past these is a table to read, not to retell. */
const SHOWN = 20;

const EXPLAIN = `You answer a question about data in one to three short sentences, in English, from the rows given and nothing else. Name the figures as the rows hold them, and put the names and figures that answer the question in **bold**. When there are five rows or fewer, name every one — a row with no value too, as having none. If the rows cannot say what the question asks — a cause, a reason, something they do not hold — say what they show and that the data does not say the rest.`;

/** A cell as the model reads it: a number as it is, a missing value as none, anything else as text. */
const cell = (value: unknown) => (typeof value === "number" ? String(value) : value === null || value === undefined ? "(none)" : JSON.stringify(value));

/** At most this many rows, and the answer names each: a few groups are read whole, the 28 with no gender among them. */
const WHOLE = 5;

/** A number as written, read one way: its value, and how many decimals it was written with. */
interface Reading {
  readonly value: number;
  readonly decimals: number;
}

/** A number written in an answer: every way its separators can be read, and whether a `%` follows it. */
interface Written {
  readonly readings: readonly Reading[];
  readonly percent: boolean;
  readonly written: string;
}

/**
 * One way of writing a number: `,` between thousands and `.` before the decimals, or the other way
 * round — the answer is asked in English, but a model asked in another language can still write
 * `231.000` or `31,04`. A reading whose groups are not of three is not one.
 */
function read(body: string, group: string, point: string): Reading | undefined {
  const [whole = "", decimals, extra] = body.split(point);
  if (extra !== undefined) return undefined;
  const groups = whole.split(group);
  if (groups.length > 1 && groups.slice(1).some((g) => g.length !== 3)) return undefined;
  const digits = groups.join("") + (decimals === undefined ? "" : `.${decimals}`);
  return /^\d+(\.\d+)?$/.test(digits) ? { value: Number(digits), decimals: decimals?.length ?? 0 } : undefined;
}

/**
 * Every number written in `text`. A `-` is a minus only where no letter or digit comes before it —
 * in `2020-2021` or `2024-03-05` it joins two numbers — and a `%`, after a space or not, makes it a share.
 */
function numbersIn(text: string): Written[] {
  return [...text.matchAll(/(?<![\p{L}\p{N}])(-?)(\d(?:[\d.,]*\d)?)(\s?%)?/gu)].map(([written, minus, body = "", percent]) => {
    const sign = minus ? -1 : 1;
    const readings = [read(body, ",", "."), read(body, ".", ",")]
      .filter((r): r is Reading => r !== undefined)
      .map((r) => ({ ...r, value: sign * r.value }));
    return { readings, percent: percent !== undefined, written };
  });
}

/** Whether `written` is `held`, read some way: rounded to the decimals it was written with — and, as a share, times 100. */
const writes = (written: Written, held: number) =>
  written.readings.some(({ value, decimals }) => {
    const close = (x: number) => Math.abs(x - value) <= 0.5 * 10 ** -decimals + Number.EPSILON;
    return close(held) || (written.percent && close(held * 100));
  });

/**
 * **The oracle: every figure is the rows'.** A number in the answer must be one a cell holds, or one
 * the question or the query's words hold (*in 2004*, *the top 5*), as written — rounded to the decimals
 * it was written with, and a percentage as a share times 100. Counted or summed by the model, it is
 * refused: a sum it did in its head is not a figure it read.
 */
export function cites(value: { answer: string }, input: ExplainInput): Finding<string>[] {
  const answer = typeof value?.answer === "string" ? value.answer.trim() : "";
  if (!answer) return [{ severity: "violation", rule: { id: "explain/empty", label: "No answer" }, place: "/answer", message: "Write the answer: one to three sentences." }];
  const held = [
    ...input.rows.flatMap((row) => Object.values(row)).flatMap((v) => (typeof v === "number" ? [v] : typeof v === "string" ? numbersIn(v).flatMap((n) => n.readings.map((r) => r.value)) : [])),
    ...numbersIn(`${input.question} ${input.read}`).flatMap((n) => n.readings.map((r) => r.value)),
  ];
  return numbersIn(answer)
    .filter((n) => !held.some((h) => writes(n, h)))
    .map((n) => ({
      severity: "violation" as const,
      rule: { id: "explain/unheld", label: "Not a figure of the rows" },
      place: "/answer",
      message: `${n.written} is not a figure the rows hold. Write only the figures they hold, as they hold them.`,
    }));
}

/**
 * **The oracle: a few rows are told whole.** At most {@link WHOLE} rows, each one's figure — its last
 * number — is in the answer, the row with no value as much as the others: a chart that shows three
 * bars and words that name two read as two answers.
 */
export function whole(value: { answer: string }, input: ExplainInput): Finding<string>[] {
  const answer = typeof value?.answer === "string" ? value.answer : "";
  if (!answer.trim() || input.rows.length > WHOLE) return [];
  const written = numbersIn(answer);
  return input.rows.flatMap((row) => {
    const figure = Object.values(row).filter((v): v is number => typeof v === "number").at(-1);
    if (figure === undefined || written.some((n) => writes(n, figure))) return [];
    const named = Object.entries(row).map(([name, v]) => `${name}: ${cell(v)}`).join("; ");
    return [{ severity: "violation" as const, rule: { id: "explain/partial", label: "A row left out" }, place: "/answer", message: `The row ${named} is not in the answer. Name every row: there are only ${input.rows.length}.` }];
  });
}

const OUTPUT = jsonSchema<{ answer: string }>({
  type: "object",
  properties: { answer: { type: "string", description: "One to three short sentences." } },
  required: ["answer"],
  additionalProperties: false,
});

/** The explain Task: the rows retold as the answer to the question, every figure one of theirs. */
export const explain = defineTask<ExplainInput, { answer: string }>({
  name: "explain",
  instructions: EXPLAIN,
  prompt: (input) => {
    const rows = input.rows.slice(0, SHOWN);
    const cut = input.truncated || input.rows.length > SHOWN;
    return [
      `Question: ${input.question}`,
      `The query read: ${input.read}`,
      `Its rows${cut ? `, the first ${rows.length}` : ""}:`,
      ...rows.map((row) => `- ${Object.entries(row).map(([name, v]) => `${name}: ${cell(v)}`).join("; ")}`),
    ].join("\n");
  },
  output: () => OUTPUT,
  verify: [cites, whole],
  attempts: 2,
});
