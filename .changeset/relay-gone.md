---
"@kanzo-tech/mosaic": minor
---

`relaySelection` is gone from `@kanzo-tech/mosaic`. `ChartHighlight` no longer needs it: each toggle in a chart with a highlight is built twice, as in vgplot's own examples, one publishing into the page and one into the chart's own selection. If you relayed one selection into another yourself, declare the selections up front and use Mosaic's `include` instead.
