// @kanzo-tech/ai/data — asking questions of data. Ask is an agent (`askAgent`), the AI SDK's
// `ToolLoopAgent` over the graph's tables, whatever model answers: it looks values up (`find`), runs
// its own SQL (`query`) and shows a chart (`show`), a spec the graph's `match` reads and checks
// (`checkSpec`). `askOffers` gives questions to start from, read off the schema with no model, and each
// chart is the dashboard tile `AnswerCard` draws, read under the page's chips.
//
// A subpath and not the root barrel because it draws with `@kanzo-tech/ui`'s analytics and table
// layers, whose engines are optional peers: a host that only chats must not install DuckDB and
// TanStack Table to import `Chat`. Nothing here knows what the data is — the `Graph` is the host's,
// and what each type and property is and holds is asked of it, never read off a format.

export { askOffers } from "./ask-offers.js";
export type { AnswerOutput, QueryRow } from "./read.js";
export { questionOf } from "./ask.js";
export type { AskInput, AskSpec } from "./ask.js";
export type { AskReading } from "./ask-reading.js";
export type { Answer, AnswerRelation, UnansweredClause } from "./answer.js";
export { askAgent, askTools } from "./ask-agent.js";
export type { AskAgentOptions, AskQueryInput, AskQueryOutput, AskSelectInput, AskSelectOutput, AskShowOutput } from "./ask-agent.js";
export { AnswerCard } from "./answer-card.js";
export type { AnswerAdded, AnswerCardProps, AnswerCardTranslations } from "./answer-card.js";
