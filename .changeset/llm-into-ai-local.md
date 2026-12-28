---
"@kanzo-tech/ai": minor
"@kanzo-tech/testing": minor
---

`@kanzo-tech/llm` is gone. The model in the page is now `@kanzo-tech/ai/local`, and the model double is `@kanzo-tech/ai/testing`. Every call is the AI SDK's own: where you used `stream` or `generate`, call `streamText` or `generateText` from `ai`, with `maxRetries: 0` if you relied on asking once.

- `setLocalProvider(localProvider({ baseURL, worker }))` becomes `configureLocalModel({ baseURL, worker, model? })`. `localModel()`, `loadLocalModel()`, `localModelLoad()` and `watchLocalModel(listener)` take no model id: a page has one model, the one `model` names or the first its listing serves.
- `@mlc-ai/web-llm` must be 0.2.89 or later. It bounds the whitespace in a JSON answer, so a structured answer is held to its schema by WebLLM itself.
- A Task can no longer declare `grammar`: no Task used it.
- `llm/silent` and `llm/truncated` are no longer thrown by the page's model. A cut-off answer reads `rawFinishReason: "length"` from `generateText`; pass `abortSignal: AbortSignal.timeout(ms)` to bound a call.
- A test that reads the page's registry finds it under `Symbol.for("@kanzo-tech/ai/local")`.

`ModelSelector` is new on `@kanzo-tech/ai`: the model picker under a composer, each model by its name, one line on what it is for, and a badge saying whether a question to it stays in the browser (*Private*) or leaves it (*Leaves browser*).
