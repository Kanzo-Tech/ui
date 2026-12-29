import type { ModelScript } from "@kanzo-tech/testing";
import type { AskReading } from "../src/data/ask-reading.js";

/**
 * **The smoke run's model** — `EVAL_DOUBLE=1`: `@kanzo-tech/ai/testing`'s double, answering a few
 * cases' questions as a right answer does: `show` with the reading (which the code makes a spec and
 * reads), then the reply placing the chart, so the runner, the page and the scoring are seen to work
 * on a machine with no GPU. It scores nothing: the set measures the model, and this is not one. Only
 * the cases it answers run, and each must pass — a reading here that the page answers wrong is the
 * runner's fault, not a model's.
 */

const reading = (r: Partial<AskReading> & Pick<AskReading, "reading" | "answer" | "measure">): AskReading => ({ group: null, show: null, filters: [], top: null, ...r });
const prizes = { agg: "count", of: "LaureateAward" } as const;

/** Each question's chart, as `show`'s reading. */
const answers: Record<string, AskReading> = {
  "How many Nobel prizes have been awarded?": reading({ reading: "count the prizes", answer: "number", measure: prizes }),
  "How many prizes were awarded in each category?": reading({ reading: "count prizes by category", answer: "breakdown", measure: prizes, group: "Category.name" }),
  "Which universities won the most prizes?": reading({ reading: "count prizes by university", answer: "breakdown", measure: prizes, group: "University.name" }),
  "How many laureates are women?": reading({
    reading: "count laureates whose gender is female",
    answer: "number",
    measure: { agg: "count", of: "Laureate" },
    filters: [{ is: "Laureate.gender=female" }],
  }),
  "How many people are women, and how many are men?": reading({ reading: "count people by gender", answer: "breakdown", measure: { agg: "count", of: "Person" }, group: "Person.gender" }),
};

/** The questions the double answers: a case runs under it only when it asks nothing else. */
export const ANSWERED = new Set(Object.keys(answers));

/** Each question's two calls: `show` first, once, then the reply that places its chart. */
export const DOUBLE: ModelScript = {
  turns: Object.entries(answers).flatMap(([question, input]) => [
    { when: question, once: true, reply: { tool: "show", input } },
    { when: question, reply: { text: "[[chart-1]]" } },
  ]),
};
