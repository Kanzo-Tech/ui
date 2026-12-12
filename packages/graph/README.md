`@kanzo-tech/graph` draws an [Apache GraphAr](https://graphar.apache.org/) graph, whole, with
cosmos.gl on the GPU: read on the page's engine, filtered as one Mosaic client beside the charts,
laid out and explored in place.

## In the chain

After the graph lands in DuckDB. [fossil](https://github.com/Kanzo-Tech/fossil-lang) compiles a
program to a GraphAr graph, the host attaches it to the page's engine with
[`@kanzo-tech/graphar`](https://github.com/Kanzo-Tech/graphar)'s `attach`, and `GraphRoot` reads
through the `Graph` that answers — its vertex and edge types, each type's relation and its reads of a
vertex, the links and a search — on `@kanzo-tech/mosaic`'s engine, as one client of the page's
crossfilter beside `@kanzo-tech/analytics`' charts. Nothing of GraphAr's format is written here,
and nothing of graphar's is imported but its types.

## Reference

[cosmos.gl](https://cosmosgl.github.io/graph) draws and lays out, on the GPU; the channels are
[Observable Plot](https://observablehq.com/plot/)'s — `fill`, `symbol`, `r`, `stroke`, `title` — and
the root is [Ark UI](https://ark-ui.com)'s shape: `GraphRoot`, `GraphRootProvider`, `useGraph`,
`useGraphContext`.

## Installation

```sh
pnpm add @kanzo-tech/graph @cosmos.gl/graph @kanzo-tech/mosaic @uwdata/mosaic-core @uwdata/mosaic-sql \
  @kanzo-tech/ui @ark-ui/react lucide-react @kanzo-tech/graphar
```

```css title="app/globals.css"
@import "tailwindcss";
@import "@kanzo-tech/ui/tailwind.css";
@import "@kanzo-tech/graph/tailwind.css";
```

Every peer is required: cosmos.gl draws, `@kanzo-tech/mosaic` (with its two Mosaic peers) is the
page's engine and crossfilter, and the parts are built from `@kanzo-tech/ui`, Ark and their icons.
`@kanzo-tech/graphar` arrives with the package; it is named here because `attach` is the host's to
call.

## Example

```tsx
import { attach } from "@kanzo-tech/graphar";
import { engine } from "@kanzo-tech/mosaic/engine";
import { GraphCanvas, GraphLegend, GraphRoot, GraphToolbar } from "@kanzo-tech/graph";

const e = await engine();
const graph = await attach(e, "archive", (paths) => paths.map((p) => `${url}/${p}`), { entry: "fossil.graph.yml" });

<GraphRoot graph={graph} engine={e} r="degree" title="label" onFailure={setFailure}>
  <GraphCanvas>
    <GraphToolbar className="absolute end-2 top-2" />
    <GraphLegend className="absolute start-2 bottom-2" />
  </GraphCanvas>
</GraphRoot>;
```
