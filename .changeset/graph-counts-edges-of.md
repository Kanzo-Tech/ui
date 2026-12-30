---
"@kanzo-tech/graph": minor
---

`GraphCounts` now says the edges it draws out of all the edges whenever a filter greys part of the graph, as it already did under bound positions: "20 nodes · 0 of 12 edges", not "20 nodes · 0 edges". A filter that keeps only one end of every edge no longer reads as a graph with no edges. The `placedEdges` translation is renamed `edgesOf`, because it is now used outside the map too. If you pass translations, rename that key.
