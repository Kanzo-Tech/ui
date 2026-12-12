---
"@kanzo-tech/graph": patch
---

`GraphSearch` matches with Mosaic's `contains` predicate, the one `ChartSearch` publishes, instead of
its own `ILIKE`. A word matches the same vertices as before (case-insensitive, a `%` or `_` meaning
itself); the statement it sends now reads `contains(lower(…), lower(…))`.
