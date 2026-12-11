---
"@kanzo-tech/mosaic": minor
"@kanzo-tech/ui": minor
"@kanzo-tech/graph": minor
"@kanzo-tech/ai": minor
---

**Mosaic 0.35 and DuckDB 2.0.** The peers `@uwdata/mosaic-core`, `@uwdata/mosaic-sql`,
`@uwdata/mosaic-plot` and `@uwdata/vgplot` are now `^0.35.1`; raise them in your `package.json`
together. `engine()` boots DuckDB-WASM `1.33.1-dev114.0`, which is DuckDB v2.0.0, the release
mosaic-core 0.35.1 pins, so your tree holds one copy.

- **One bundle.** The engine boots DuckDB-WASM's `base` bundle, which needs WebAssembly exceptions
  (every current browser). Your bundler now emits `duckdb-browser-base.worker.<hash>.js` and
  `duckdb-base.<hash>.wasm` instead of the `eh` and `mvp` pairs.
- **Add `https://extensions.duckdb.org` to your CSP's `connect-src`.** `parquet`, `httpfs` and `json`
  no longer ship in `@kanzo-tech/mosaic`: the engine loads them by name from DuckDB's repository,
  which signs them, and DuckDB verifies each before it runs it. A page whose policy refuses that
  origin boots to `engine/unavailable`.
- **A chart's stale statement is interrupted.** The coordinator now hands every query a signal, and
  the engine's connector stops the statement in DuckDB when the coordinator aborts it, exactly as a
  signal passed to `Engine.query` already did.
