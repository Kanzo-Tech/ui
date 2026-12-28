---
"@kanzo-tech/ai": patch
---

`useAgentChat` streams the agent's words at a steady pace, through the AI SDK's `smoothStream`, instead of in the bursts a provider sends them in.
