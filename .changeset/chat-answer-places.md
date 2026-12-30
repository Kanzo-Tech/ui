---
"@kanzo-tech/ai": minor
---

`Chat` draws an answer as one stretch of streamed words, with each `answers` result where the words place it. A call to an `answers` tool is now a step of the folded work like any other; its result carries a `ref`, and a line of the answer reading `[[ref]]` is where its renderer draws it. A result the answer never places is drawn under the answer once it is written. Before, each such call was drawn where it was made, which split the answer into words, a pause, a chart, a pause, more words.
