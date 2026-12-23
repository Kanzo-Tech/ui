---
"@kanzo-tech/ai": minor
---

Ask answers in words. After its read, Ask runs a new Task, `explain`, that writes one to three sentences from the rows, in English, and an oracle, `cites`, refuses any figure the rows, the question or the query do not hold; a figure is read with either separator (`231,000` or `231.000`, `31.04%` or `31,04 %`), in case the model writes another language's. When the words do not hold after two attempts, or the model fails on them, Ask writes its own sentence from the rows as before; the turn still ends with its card. The words come as the message's text, above the answer card.

Ask also shows its steps: a third data part, `data-steps` (`AskWork`, `ASK_PARTS.steps`), says what it is doing as it goes — read the question, write the query, run it (with its SQL), write the answer — and `AskSteps` draws it as a fold, "Ran 1 query · 1.4 s" ("Ran no query" when the turn ended before one ran). `askKeep` keeps the steps without their SQL or row counts. Ask leaves the edge case out of its schema for a graph whose types reach no edge. Add `steps: (part) => <AskSteps steps={part.data} />` where you draw Ask's other parts; a host that draws only `answer` and `ask` loses nothing but the fold. `AskTranslations` gains `rows`, `again` and `unheld`; `AskStepsTranslations` has `stopped` beside `done`.
