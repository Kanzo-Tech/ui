---
"@kanzo-tech/ai": minor
---

Ask reads every question a second way before it answers: the model also writes the question as one SQL statement, and an answer is shown only when that statement and the answer's own query read the same rows. When they differ, or the SQL does not run, the reply is a decision instead of an answer — "Did you mean this?", with the answer's reading as one option and "Neither" as the other — and the second statement is in the steps under the new `check` step. Picking the reading answers it with no model; picking "Neither" asks the person to say it another way.

Each question now costs one more call to the model. A host drawing `AskSteps` with its own words adds `check` to its `AskStepsTranslations`; one with its own `AskChatTranslations` can add `same`, `differ` and `neither`. A host that scripts its model in tests answers the second call with `{ "sql": "…" }`.
