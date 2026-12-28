---
"@kanzo-tech/ai": patch
---

Ask's agent draws its charts before it writes, and then writes the answer in one go, placing each chart by the `ref` that `show` returns (`AskShowOutput` now carries `ref`).
