---
"@kanzo-tech/ai": minor
---

Ask answers in words. After its read, Ask runs a new Task, `explain`, that writes one to three sentences from the rows in the question's language, and an oracle, `cites`, refuses any figure the rows, the question or the query do not hold; when the words do not hold after two attempts, Ask writes its own sentence from the rows as before. The words come as the message's text, above the answer card.

Ask also shows its steps: a third data part, `data-steps` (`AskWork`, `ASK_PARTS.steps`), says what it is doing as it goes — read the question, write the query, run it (with its SQL), write the answer — and `AskSteps` draws it as a fold, "Ran 1 query · 1.4 s". Add `steps: (part) => <AskSteps steps={part.data} />` where you draw Ask's other parts; a host that draws only `answer` and `ask` loses nothing but the fold. `AskTranslations` gains `rows`, `again` and `unheld`.
