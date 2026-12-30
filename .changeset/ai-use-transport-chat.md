---
"@kanzo-tech/ai": minor
---

`useTransportChat` is exported beside `useAgentChat`: pass it a function that builds your own `ChatTransport` (an agent made per request from what the page holds when it is sent) and you get the same kept chat, with `load`, `save` and the thrown error, that `useAgentChat` gives.
