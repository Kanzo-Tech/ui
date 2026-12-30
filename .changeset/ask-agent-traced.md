---
"@kanzo-tech/ai": minor
---

Ask's agent (`askAgent`) gives each query a title saying what it looks for, which `Chat` shows as the step's line. A query's result now holds every row it read, for the person to see, while the model reads only the first `rows` (20 unless the host sets `rows`) and is told how many there were. A new `show` tool draws the answer as the same `AnswerCard` every Ask answer is, so it can be added to a dashboard. `unbacked` is removed: it matched numbers in the answer against the rows and flagged street names while passing any figure some cell happened to hold. Each query, a press away in the steps, is the answer's trace instead.
