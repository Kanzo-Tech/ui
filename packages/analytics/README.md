# @kanzo-tech/analytics

Charts, dashboards and the filters over them. Every part is a Mosaic client of the page's one
coordinator: the charts compile to vgplot, the filters publish clauses into the page's selection,
and DuckDB answers every read. It is a front-end of [`@kanzo-tech/mosaic`](../mosaic), the
conductor, drawn with [`@kanzo-tech/ui`](../ui).

```sh
pnpm add @kanzo-tech/analytics @kanzo-tech/ui @kanzo-tech/mosaic @kanzo-tech/graphar \
  @uwdata/mosaic-core @uwdata/mosaic-sql @uwdata/vgplot @uwdata/mosaic-plot \
  @tanstack/react-table valibot
```

It holds two layers over one coordinator and one crossfilter: the charts grammar (`MosaicProvider`,
`ChartRoot`, marks, interactors, inputs, `ChartStat`) and the BI kit built from it — `Dashboard`
with `DashboardStat`, `ChartCard`, `DetailTable` and `FilterBar`, drawn from a relation's
`useFieldStats` and a JSON `DashboardSpec` the host saves. Mosaic itself — the engine, the
coordinator, `Query`, the aggregates, the clauses — is imported from `@kanzo-tech/mosaic`, the one
door to it; this package re-exports none of it.

```tsx
import { engine } from "@kanzo-tech/mosaic/engine";
import { Dashboard, FilterBar, MosaicProvider } from "@kanzo-tech/analytics";

const e = await engine();
<MosaicProvider engine={e}>
  <FilterBar table="sightings" />
  <Dashboard table="sightings" value={saved} onChange={save} />
</MosaicProvider>;
```

The docs site's Analytics section has the mental model, the spec field by field, a host recipe
(debounced saves, read-only, custom labels and colours) and the pitfalls.
