`@kanzo-tech/llm` is the two doors to a model's answer, without React: `stream` and `generate`,
each asking once; `localModel`, a model that runs in the page; and the one model double.

## In the chain

Below `@kanzo-tech/ai` and beside the host's own agent: every model call the library makes passes
through it, once, and a server route or a test that needs a model and none of the components uses it
alone. Its failures are `@kanzo-tech/shared`'s `Problem`, and `@kanzo-tech/testing` registers its
double in the same provider registry `localModel` resolves through.

## Reference

[Vercel's AI SDK](https://ai-sdk.dev), a required peer imported by name: nothing of it is
re-exported, so `ToolLoopAgent`, `tool`, `Output` and the message types come from `ai`. The model
in the page is [WebLLM](https://github.com/mlc-ai/web-llm) on WebGPU, through the AI SDK provider
[`@browser-ai/web-llm`](https://www.npmjs.com/package/@browser-ai/web-llm).

## Installation

```sh
pnpm add @kanzo-tech/llm ai
pnpm add @browser-ai/web-llm @mlc-ai/web-llm   # for @kanzo-tech/llm/local, a model in the page
```

`ai` is required, and installed once, so the host's agent and `@kanzo-tech/ai`'s components share
one `UIMessage` and one transport. The WebLLM pair are optional peers only `/local` reaches.

## Example

```ts
import { stream } from "@kanzo-tech/llm";
import { localModel } from "@kanzo-tech/llm/local";

// The model runs in the page, on WebGPU: no key, no server, nothing leaves the browser.
const model = localModel("Qwen3-4B-q4f16_1-MLC");
const { text } = stream({ model, prompt: "Name three Spanish rivers." });
for await (const chunk of text) write(chunk);
```
