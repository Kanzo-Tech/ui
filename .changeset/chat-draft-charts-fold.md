---
"@kanzo-tech/ai": patch
---

`Chat` keeps an `answers` tool called before the work's last step (a chart the agent showed and then went on from) folded with the work, as one of its steps. The answer under the fold is only what comes after the work, so it no longer arrives chart by chart while the work runs.
