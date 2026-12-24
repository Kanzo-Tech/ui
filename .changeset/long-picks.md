---
"@kanzo-tech/mosaic": patch
"@kanzo-tech/analytics": patch
---

A large lasso or box on a graph no longer slows every chart on the page. `clauseSemiJoin` and `clauseAntiJoin` write a list of 1,024 or more integer keys as one string that DuckDB splits, `key IN (SELECT unnest(string_split('…', ','))::BIGINT)`, instead of one literal per key: with 173,683 vertices picked, each statement under the pick took about 2 s in DuckDB-WASM and now takes about 0.1 s. Shorter lists, and lists of strings, are written as before. The clause's `value` is still the keys.

In `@kanzo-tech/analytics`, a chart shows a skeleton until its marks first answer, so a chart still waiting on a slow query no longer looks empty.
