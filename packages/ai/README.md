`@kanzo-tech/ai` is what knows a model is on the other end: Tasks, where a small model fills a small
artefact that oracles check; a field the model helps fill; and a conversation, with data or without.

## In the chain

It is the last link before the product. It draws with `@kanzo-tech/ui`'s parts and reaches the
model through the AI SDK — any provider it has, a local server (Ollama, LM Studio, vLLM) as much as a
cloud one; its `/data` door, Ask, answers with an `@kanzo-tech/analytics` tile over a relation of the page's
DuckDB, read through `@kanzo-tech/mosaic`. Nothing in `@kanzo-tech/ui` may depend on it.

## Reference

[Vercel's AI SDK](https://ai-sdk.dev): `useChat`, the agent and the `UIMessage` are the SDK's,
and none of it is re-exported, so a host imports it from `ai` by name. The transcript's behaviours
come from [AI Elements](https://ai-sdk.dev/elements), a source rather than a reference: it is not
installable here, so nothing goes red when the two drift
([Chat](https://kanzo-tech.github.io/ui/docs/ai/chat#ai-elements-is-a-source-not-a-reference) has
what was taken).

## Installation

```sh
pnpm add @kanzo-tech/ai ai @ai-sdk/react @kanzo-tech/ui @ark-ui/react lucide-react
```

```css title="app/globals.css"
@import "tailwindcss";
@import "@kanzo-tech/ui/tailwind.css";
@import "@kanzo-tech/ai/tailwind.css";
```

`@kanzo-tech/ai/data` needs `@kanzo-tech/analytics`,
`@kanzo-tech/mosaic` and `@tanstack/react-query` as well, optional peers a host that only chats
never installs.

## Example

```tsx
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { ToolLoopAgent } from "ai";
import { Chat, useAgentChat } from "@kanzo-tech/ai";

// Any AI SDK model: here an OpenAI-compatible one behind the host's own server, which holds the key.
const model = createOpenAICompatible({ name: "workspace", baseURL: "/api/ai" })("default");
const agent = new ToolLoopAgent({ model });

export function Conversation() {
  const chat = useAgentChat(agent);
  return <Chat chat={chat} />;
}
```
