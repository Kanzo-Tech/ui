---
"@kanzo-tech/ai": minor
---

Ask reads every question a second way before it answers: the model also writes the question as one SQL statement, and an answer is shown only when that statement and the answer's own query read the same rows. When they differ, or the SQL does not run, the reply is a decision instead of an answer — "Which did you mean?", with both readings as options, each showing what it read, and "Neither" — and the second statement is in the steps under the new `check` step. Picking the first reading answers it with no model, picking the second gives its rows as a table, and picking "Neither" asks the person to say it another way. When both readings find nothing (no rows, or a count of zero) the reply asks too, since two wrong readings find nothing alike. When the second reading says the data cannot answer the question, or that it reads two ways, the reply says so and nothing is answered.

Each question now costs one more call to the model. A host drawing `AskSteps` with its own words adds `check` to its `AskStepsTranslations`; one with its own `AskChatTranslations` can add `same`, `differ`, `neither`, `nothing` and `asSql`. A host that scripts its model in tests answers the second call with `{ "answer": "sql", "sql": "…" }`.
