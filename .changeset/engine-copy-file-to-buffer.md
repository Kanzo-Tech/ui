---
"@kanzo-tech/mosaic": minor
---

The engine hands back what DuckDB writes: `copyFileToBuffer(name)` returns the bytes of a file a
`COPY … TO 'name'` wrote, which is how `@kanzo-tech/graphar/write` gets its Parquet chunks out of
the worker. `dropFiles(names)` now also removes such a file. An engine you build yourself over
`internalEngineOver` needs the new member.
