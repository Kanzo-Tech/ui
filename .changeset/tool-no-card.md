---
"@kanzo-tech/ai": minor
---

A tool call is no longer a bordered card: `Tool` is a title line that folds, with its body under it at the column's full width, and the steps in `Chat`'s folded work lose the rail on their left. `Chat` takes `outcome`, `(part) => ({ label, failed? })`, to say how a call that returned ended, read from its result — *1 error* drawn as a failure where the state alone said *Done* — and `Tool` takes the same as `outcome`. `ToolOutcome` is exported.
