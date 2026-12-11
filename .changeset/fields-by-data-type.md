---
"@kanzo-tech/ui": minor
"@kanzo-tech/graph": minor
"@kanzo-tech/ai": patch
---

A field is what the graph says its property holds: its GraphAr data type, never the engine's type.
`FieldStat` carries `dataType` in place of `type`, and is a union on `kind`, so a `temporal` field's
`dataType` is a `Temporal` (`date`, `timestamp`, `time` or `year`). `FieldColumn` is `{ name, property }`:
pass the `Property` the `Graph` describes instead of copying its `type`, `primary` and `stats`.
`formatTemporal` takes a `Temporal` in place of a DuckDB type name, and shows a `timestamp` in the
viewer's zone, as the instant it is. A year the writer stores as GraphAr's user-defined `year` is now a
time: the timeline offers it, and the dashboard bins it by year. Needs `@kanzo-tech/graphar`
0.1.0-alpha.8.
