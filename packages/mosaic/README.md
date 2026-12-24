`@kanzo-tech/mosaic` is the Mosaic conversation: the page's one DuckDB-WASM engine, the coordinator
inside it, the one crossfilter every chart, graph and answer filters by and publishes into, and, in
`@kanzo-tech/mosaic/react`, the provider that holds them for the page. Only that entry has React.

## In the chain

The conductor. `@kanzo-tech/graphar`'s `attach` lands a graph in its engine, and
`@kanzo-tech/analytics`, `@kanzo-tech/graph` and `@kanzo-tech/ai/data` are its clients: each part
declares the query it wants, the coordinator runs it, and a clause one part publishes filters every
other without either knowing about the other. It is the one door to Mosaic: those packages import
mosaic-core and mosaic-sql through it and nothing else, and a host that draws a graph and no chart
installs no vgplot.

## Reference

[Mosaic](https://idl.uw.edu/mosaic/) — `Coordinator`, `MosaicClient`, `Selection`, the clauses,
`Query` and the aggregates are mosaic-core's and mosaic-sql's own, re-exported under their names —
over [DuckDB-WASM](https://duckdb.org/docs/stable/clients/wasm/overview), at the exact release the
engine boots. Everything is on Mosaic's public API: a guard fails on any `_` member of a Mosaic
object reached from a shipped package.

## Installation

```sh
pnpm add @kanzo-tech/mosaic @uwdata/mosaic-core @uwdata/mosaic-sql
```

Both peers are required, and installed once: two copies of Mosaic are two coordinators, and two
coordinators are two crossfilters that never hear each other. DuckDB-WASM is a dependency. `react`
is an optional peer, for `@kanzo-tech/mosaic/react` alone.

## Example

```ts
import { count, loadParquet, Query } from "@kanzo-tech/mosaic";
import { engine } from "@kanzo-tech/mosaic/engine";

const e = await engine();
const signal = AbortSignal.timeout(10_000);
await e.query(String(loadParquet("sightings", "https://example.org/sightings.parquet")), { signal });
const answer = await e.query(String(Query.from("sightings").select({ n: count() })), { signal });
```
