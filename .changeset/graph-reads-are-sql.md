---
"@kanzo-tech/graph": minor
"@kanzo-tech/ai": minor
---

`@kanzo-tech/graphar` 0.1.0-alpha.4 or later is now required. In that version every `Graph` read is SQL that your engine runs, and `vertex`, `links` and `values` no longer query by themselves. The graph view already runs them on the `engine` you pass it, so a page that passes `graph` and `engine` needs no change.

Ask now needs the engine too:
- `AskInput` gains `engine`.
- `AskChips`' `over` is `{ graph, engine }`.
- `askOffers` takes `engine` beside `graph`.

`useAskChat` already had the engine, so it needs no change.
