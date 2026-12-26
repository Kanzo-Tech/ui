---
"@kanzo-tech/graph": patch
---

Brushing the Timeline over a year (a property the mapping declares `xsd:gYear`) now filters the graph canvas instead of failing with "Cannot mix values of type VARCHAR and DECIMAL in BETWEEN". Every type's rows read a year as its integer, as the vertices' union already did, so the canvas, the search and the titles see the same number the Timeline brushes. Nothing to change in a host.
