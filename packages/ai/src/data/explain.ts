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

const EXPLAIN = `You answer a question about data in one to three short sentences, in the language of the question, from the rows given and nothing else. Name the figures as the rows hold them, and put the names and figures that answer the question in **bold**. If the rows cannot say what the question asks — a cause, a reason, something they do not hold — say what they show and that the data does not say the rest.`;

/** A cell as the model reads it: a number as it is, anything else as text. */
const cell = (value: unknown) => (typeof value === "number" ? String(value) : JSON.stringify(value));

/** Every number written in `text`, with how many decimals it was written with and whether a `%` follows it. */
function numbersIn(text: string): { value: number; decimals: number; percent: boolean; written: string }[] {
  return [...text.matchAll(/-?\d[\d,]*(?:\.\d+)?%?/g)].map(([written]) => {
    const percent = written.endsWith("%");
    const digits = written.replace(/[,%]/g, "");
    return { value: Number(digits), decimals: digits.split(".")[1]?.length ?? 0, percent, written };
  });
}

/** Whether `written` is `held`, as written: rounded to the decimals it was written with — and, as a share, times 100. */
const writes = (written: ReturnType<typeof numbersIn>[number], held: number) => {
  const close = (value: number) => Math.abs(value - written.value) <= 0.5 * 10 ** -written.decimals + Number.EPSILON;
  return close(held) || (written.percent && close(held * 100));
};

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
    ...input.rows.flatMap((row) => Object.values(row)).flatMap((v) => (typeof v === "number" ? [v] : typeof v === "string" ? numbersIn(v).map((n) => n.value) : [])),
    ...numbersIn(`${input.question} ${input.read}`).map((n) => n.value),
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
  verify: [cites],
  attempts: 2,
});
