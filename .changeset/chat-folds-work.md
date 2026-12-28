---
"@kanzo-tech/ai": minor
---

`Chat` now folds an answer's work into one line above it: the tool calls, the words between them and any thinking stay open while the model works, the line saying what it is doing, and fold away once the answer begins into "Used 3 tools" (`translations.worked` words it per tool). Each call in the fold stays closed until opened. The answer is drawn whole under the line. Two new props: `label` gives a call's line in the reader's words (the tool's name by default), and `answers` names the tools whose call is the answer, such as a chart, drawn with the answer instead of in the fold. `Tool` takes `opens={false}` to stay closed once its call settles.
