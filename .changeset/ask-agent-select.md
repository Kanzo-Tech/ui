---
"@kanzo-tech/ai": minor
---

Ask's agent can select in the graph the things its answer names. Pass the page's selection, `askAgent({ model, engine, graph, selection })`, and the agent gets a `select` tool: a statement returning the `id` of one vertex type, published on that selection as one clause, so the graph greys what it does not hold and the dashboard narrows. Its chip is titled as the model titled the selection and takes it back; a second `select` replaces the first. Without `selection` the agent is not offered the tool. `AskSelectInput` and `AskSelectOutput` are exported.
