---
"@kanzo-tech/ai": minor
---

An Ask answer read under the page's filter now says how much of the data it was read from: "Read from 708 of 1,018 laureates, under the page's filter: Lasso." The figures count the answer's pattern's first vertex, under the filter as it was when the answer landed and in all. `AnswerCardTranslations`' `under` is now a function, `(clauses, subset?) => string`, where `subset` is `{ kept, total, things }` once counted. A host that passed a string for `under` writes the whole sentence in that function instead.
