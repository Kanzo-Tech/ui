---
"@kanzo-tech/analytics": minor
"@kanzo-tech/ai": patch
---

`MosaicProvider` takes `crossfilter` (default `true`). Pass `crossfilter={false}` on a page where nothing follows a filter, such as Ask answers shown on their own: a `ChartCard` then draws no pick or brush and no *Click a bar to filter*, and an `AnswerCard` offers no *Filter the page to these rows*. `useMosaic()` returns it as `crossfilter`.

A bar chart no longer says *0 of 0 values* when its field's statistics state no distinct count; it says nothing of the count. A bar chart's hover box opens on the pointer's other side near the chart's right or bottom edge, so it stays inside the card. An answer whose bar field has no stated count no longer disables *Filter the page* as keeping everything. Nothing to edit.
