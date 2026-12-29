---
"@kanzo-tech/ai": minor
---

Ask is one agent now, whatever model answers it: `askAgent` with `useAgentChat` and `Chat`, the same for a model in the page (`localModel`, Qwen through WebLLM) and one you reach. The Task path is gone, with no replacement under its old names: `useAskChat`, `askEdit`, `askKeep`, `AskSteps`, `AskChips`, `explain`, the `ask` Task and the types `AskChatOptions`, `AskChatTranslations`, `AskMessage`, `AskTurn`, `AskStep`, `AskWork`, `AskStepsProps`, `AskStepsTranslations`, `AskChipsProps`, `AskChip`, `AskContext`, `ExplainInput` and `AskOutput` are removed from `@kanzo-tech/ai/data`.

To move: build the agent with `askAgent({ model, engine, graph })`, run it with `useAgentChat(agent)`, and draw each chart in `Chat`'s `tools.show` as an `AnswerCard` of its `AskShowOutput`, with `answers={["show"]}`. Send a suggested question from `askOffers` as its words, `message={(spec) => ({ text: questionOf(spec) })}`; `questionOf` is exported for that. The agent's `find` looks a value up among every value of the graph's text properties, so *born in Japan* finds `Country.name = Japan` however rare it is, and *Chemestry* finds *Chemistry*.
