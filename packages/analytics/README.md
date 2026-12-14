`@kanzo-tech/analytics` is the charts and the mini BI kit over the page's DuckDB: Observable Plot's
grammar as JSX, and a `Dashboard` read from what a graph says of its properties, every part a
filter of every other.

## In the chain

A front-end of [`@kanzo-tech/mosaic`](https://kanzo-tech.github.io/ui/docs/mosaic), drawn with
`@kanzo-tech/ui`'s parts. Every part is a Mosaic client of the page's one coordinator: a chart
compiles to vgplot, a filter publishes a clause into the page's one crossfilter, and DuckDB answers
every read. A dashboard reads a graph that `@kanzo-tech/graphar`'s `attach` answered, and
`@kanzo-tech/graph` is the sibling on the same crossfilter, a GPU canvas instead of a plot.

## Reference

[Mosaic](https://idl.uw.edu/mosaic/) and its [vgplot](https://idl.uw.edu/mosaic/vgplot/) for the
queries, the clients and the selections, and [Observable Plot](https://observablehq.com/plot/) for
the marks, the channels and the interactors, whose names the parts keep (`ChartBarY` is Plot's
`barY`). Mosaic itself is imported from `@kanzo-tech/mosaic`, the one door to it; this package
re-exports none of it.

## Installation

```sh
pnpm add @kanzo-tech/analytics @kanzo-tech/ui @kanzo-tech/mosaic @kanzo-tech/graphar \
  @uwdata/mosaic-core @uwdata/mosaic-sql @uwdata/vgplot @uwdata/mosaic-plot \
  @tanstack/react-table valibot
```

```css title="app/globals.css"
@import "tailwindcss";
@import "@kanzo-tech/ui/tailwind.css";
@import "@kanzo-tech/analytics/tailwind.css";
```

Every peer is required: there is nothing here without any of them. DuckDB-WASM is not among them;
`@kanzo-tech/mosaic` depends on the exact release its `engine()` boots.

## Example

```tsx
import { attach } from "@kanzo-tech/graphar";
import { engine } from "@kanzo-tech/mosaic/engine";
import { Dashboard, FilterBar, MosaicProvider } from "@kanzo-tech/analytics";

const e = await engine();
const graph = await attach(e, "archive", resolve, { entry: "fossil.graph.yml" });
const sightings = [{ as: "sighting", type: "Sighting" }];

<MosaicProvider engine={e} graph={graph} onFailure={report}>
  <FilterBar relation={sightings} rowNoun="sightings" />
  <Dashboard relation={sightings} value={saved} onChange={save} />
</MosaicProvider>;
```
