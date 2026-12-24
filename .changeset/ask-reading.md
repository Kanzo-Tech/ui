---
"@kanzo-tech/ai": minor
---

Ask's model no longer writes the pattern its answer reads. It writes a short reading of the question: what is counted or measured, the values that pin it, and what it is broken down by or lists, each name chosen from the graph's own. Ask makes that reading the spec, reaching each type along the graph's one shortest path. When a type can be reached two shortest ways, the reply is a decision with one option per way ("The data links these two ways. Which did you mean?"), and the option picked is answered with no model. The answer's card, chips and crossfilter are unchanged.

A model may also answer that a question has two readings, or that the data cannot answer it. The reply then says so in words (`AskChatTranslations.unclear`, or `failed`), and nothing is read. A host that scripts its model in tests answers Ask's first call with a reading (`AskReading`) instead of `{ spec }`.
