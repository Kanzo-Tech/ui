---
"@kanzo-tech/llm": minor
"@kanzo-tech/ai": patch
---

A structured answer from `localModel` (`Output.object`, `Output.array`) is now held to the layout `JSON.stringify(value, null, 2)` writes, instead of WebLLM's own `json_object`, which let the model write whitespace without end: a call could run to the end of the context and never answer. A schema keyword the local model cannot be held to, or an empty `enum` or `anyOf`, now throws a `TypeError` naming it and its place, where before it was passed to WebLLM; Kanzo's Tasks use none. `topP`, `seed` and `providerOptions["web-llm"].extra_body` reach WebLLM on a structured call as on any other.

A structured call ends by a deadline, 60 s after the engine is ready to answer it: past it the generation is interrupted and the call rejects as the `Problem` `llm/silent`, with `after` the deadline in milliseconds and `stage` `"generating"`. Set it with `localProvider({ deadline })`. Describe `llm/silent` where you describe `llm/truncated`.

`propose` asks the model for at least one offer, so a local model no longer answers with none.

A model that fails to load in its worker now says why — `The model did not load: <what WebLLM's worker said>` — where before it said `Failed to initialize WebLLM engine: Unknown error`.
