import type { ModelScript } from "@kanzo-tech/testing";
import type { AskReading } from "../src/data/ask-reading.js";

/**
 * **The smoke run's model** — `EVAL_DOUBLE=1`: `@kanzo-tech/ai/testing`'s double, answering a few
 * cases' questions as a right answer does: first the reading (`askReading`, which the code makes a
 * spec), then the same question as SQL (`askSql`, the second reading the answer must agree with), so the runner, the page and the scoring are seen to work on a machine with no GPU. It scores
 * nothing: the set measures the model, and this is not one. Only the cases it answers run, and each
 * must pass — a reading here that the page answers wrong is the runner's fault, not a model's.
 *
 * None of them names a type the graph reaches two ways (a prize's country: its laureate's birth or its
 * university's), which is a question for the person, not an answer, so the smoke run has no turn for it.
 */

const reading = (r: Partial<AskReading> & Pick<AskReading, "reading" | "answer" | "measure">): AskReading => ({ group: null, show: null, filters: [], top: null, ...r });
const prizes = { agg: "count", of: "LaureateAward" } as const;

/** Each question's two answers: the reading, and the SQL it is checked against (`ask-sql.ts`'s tables). */
const answers: Record<string, [AskReading, string]> = {
  "How many Nobel prizes have been awarded?": [reading({ reading: "count the prizes", answer: "number", measure: prizes }), "SELECT count(*) FROM LaureateAward"],
  "How many prizes were awarded in each category?": [
    reading({ reading: "count prizes by category", answer: "breakdown", measure: prizes, group: "Category.name" }),
    "SELECT c.name, count(*) FROM LaureateAward a JOIN LaureateAward_category_Category e ON e.src = a.id JOIN Category c ON c.id = e.dst GROUP BY 1",
  ],
  "Which universities won the most prizes?": [
    reading({ reading: "count prizes by university", answer: "breakdown", measure: prizes, group: "University.name" }),
    "SELECT u.name, count(*) FROM LaureateAward a JOIN LaureateAward_university_University e ON e.src = a.id JOIN University u ON u.id = e.dst GROUP BY 1",
  ],
  "How many laureates are women?": [
    reading({ reading: "count laureates whose gender is female", answer: "number", measure: { agg: "count", of: "Laureate" }, filters: [{ is: "Laureate.gender=female" }] }),
    "SELECT count(*) FROM Laureate WHERE gender = 'female'",
  ],
  "How many people are women, and how many are men?": [
    reading({ reading: "count people by gender", answer: "breakdown", measure: { agg: "count", of: "Person" }, group: "Person.gender" }),
    "SELECT gender, count(*) FROM Person GROUP BY 1",
  ],
};

/** The questions the double answers: a case runs under it only when it asks nothing else. */
export const ANSWERED = new Set(Object.keys(answers));

/** Both calls' prompts begin with the question: the reading is asked first, so it answers once and the SQL after it. */
export const DOUBLE: ModelScript = {
  turns: Object.entries(answers).flatMap(([question, [object, sql]]) => [
    { when: `Question: ${question}`, once: true, reply: { object } },
    { when: `Question: ${question}`, reply: { object: { answer: "sql", sql } } },
  ]),
};
