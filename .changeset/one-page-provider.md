---
"@kanzo-tech/mosaic": minor
"@kanzo-tech/analytics": minor
"@kanzo-tech/graph": minor
"@kanzo-tech/ai": minor
---

`MosaicProvider` and `useMosaic` now come from `@kanzo-tech/mosaic/react`, and every package reads that one provider: the charts, the dashboard, Ask and now the graph. Mount it once with the page's engine, graph and `onFailure`, and pass none of them down.

**Breaking.** Change `import { MosaicProvider, useMosaic } from "@kanzo-tech/analytics"` to `import { MosaicProvider, useMosaic } from "@kanzo-tech/mosaic/react"`. `MosaicProviderProps` and `MosaicContextValue` moved with them. `@kanzo-tech/mosaic` gains `react` as an optional peer, needed only by this entry.

**Breaking.** `GraphRoot` and `useGraph` no longer take `engine`, `graph`, `filterBy` or `onFailure`: they read the provider's engine, graph and selection, and send failures to its `onFailure`. Delete those props and put the root under a `MosaicProvider`; move a root's `onFailure` to the provider. A graph with no engine yet is no longer a root with `engine={null}`: render the provider and the root once the engine exists, and pass `graph={null}` until the graph is attached.

`useMosaic()` also returns `page`, the outermost provider's identity, which `@kanzo-tech/analytics` keys the filter bar's and tile editor's slots on, so a provider nested for another relation still draws in the page's bar.
