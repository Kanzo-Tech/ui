---
"@kanzo-tech/ai": minor
"@kanzo-tech/testing": minor
---

`@kanzo-tech/llm` is gone, and with it the model in the page: nothing here runs a model in the browser any more. Pass `@kanzo-tech/ai` a model from any AI SDK provider, such as `createOpenAICompatible({ name, baseURL })(id)` from `@ai-sdk/openai-compatible` pointed at your own server. Every call is the AI SDK's own: where you used `stream` or `generate`, call `streamText` or `generateText` from `ai`, with `maxRetries: 0` if you relied on asking once.

- `localProvider`, `setLocalProvider` and everything under `@kanzo-tech/llm/local` are removed with no replacement, and `@mlc-ai/web-llm` is no longer a peer.
- The model double is `scriptedModel` from `@kanzo-tech/ai/testing`. In an end-to-end test, `playwright(page, { models: { "**/api/ai/chat/completions": script } })` answers that URL as an OpenAI-compatible endpoint, and `env.prompts(url)` reads what it was asked. `chatCompletions(script)` is the same answer for another router.
- A Task can no longer declare `grammar`: no Task used it.
- The `llm/unavailable`, `llm/truncated` and `llm/silent` problems are removed: nothing throws them. A cut-off answer reads `rawFinishReason: "length"` from `generateText`; pass `abortSignal: AbortSignal.timeout(ms)` to bound a call.

`ModelSelector` is new on `@kanzo-tech/ai`: the model picker under a composer, its models grouped under the connection that serves them, each group saying where a question goes, *Local* or *Sent to Anthropic*, from the `local` and `to` the host verified.
