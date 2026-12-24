import { ChainOfThought, ChainOfThoughtStep } from "../chain-of-thought.js";
import { Reasoning, ReasoningContent, ReasoningTrigger } from "../reasoning.js";
import type { AskStep, AskWork } from "./ask-chat.js";

/** Every word the steps say. English by default. */
export interface AskStepsTranslations {
  /** Each step's line, by its id. */
  read: string;
  write: string;
  check: string;
  run: string;
  answer: string;
  /** The fold's line once the turn is done: how long it took, in seconds. */
  done: (seconds: number) => string;
  /** The same, for a turn that ended before its query ran: a decision, or a question it could not answer. */
  stopped: (seconds: number) => string;
}

const ENGLISH: AskStepsTranslations = {
  read: "Read the question",
  write: "Wrote the query",
  check: "Read it another way",
  run: "Ran the query",
  answer: "Wrote the answer",
  done: (seconds) => `Ran 1 query · ${seconds} s`,
  stopped: (seconds) => `Ran no query · ${seconds} s`,
};

export interface AskStepsProps {
  /** A `data-steps` part's data. */
  steps: AskWork;
  translations?: Partial<AskStepsTranslations>;
  className?: string;
}

/**
 * **What Ask did to answer, as it does it** — a turn's `data-steps` part: reading the question, writing
 * the query, running it, writing the answer. The fold is `Reasoning`'s, open while the work goes on
 * and folded away once it is done, its line then saying how long it took; each step is a
 * `ChainOfThoughtStep`, and the query's is its SQL, the statement the answer's card reads. Nothing here
 * is new to the library: the work's steps are drawn as a model's thinking is.
 */
export function AskSteps(props: AskStepsProps) {
  const { steps, translations, className } = props;
  const t = { ...ENGLISH, ...translations };
  const working = steps.ms === undefined;
  const now = steps.steps.find((s) => s.status === "active");
  const seconds = Math.max(0.1, Math.round((steps.ms ?? 0) / 100) / 10);
  const ran = steps.steps.some((s) => s.id === "run");
  const line = working ? (now ? `${t[now.id]}…` : undefined) : (ran ? t.done : t.stopped)(seconds);
  return (
    <Reasoning className={className} part={{ type: "reasoning", text: "", state: working ? "streaming" : "done" }} slot="ask-steps">
      <ReasoningTrigger>{line}</ReasoningTrigger>
      <ReasoningContent className="whitespace-normal">
        <ChainOfThought>
          {steps.steps.map((step) => (
            <ChainOfThoughtStep description={step.detail} key={step.id} label={t[step.id]} status={step.status}>
              {step.sql && <Sql sql={step.sql} />}
            </ChainOfThoughtStep>
          ))}
        </ChainOfThought>
      </ReasoningContent>
    </Reasoning>
  );
}

/**
 * A step's SQL: the statement as it is, wrapped to the panel's width in the page's monospace, in a box
 * of its own that scrolls past a few lines — read to check what was asked, not a document to download,
 * so none of a code block's header and line numbers, and never cut at the edge.
 */
function Sql({ sql }: { sql: AskStep["sql"] }) {
  return <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-muted-foreground text-xs">{sql}</pre>;
}
