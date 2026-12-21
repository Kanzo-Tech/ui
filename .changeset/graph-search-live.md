---
"@kanzo-tech/graph": minor
---

`GraphSearch` filters the page as you type. At each pause, the free text, the `type:` chips and each `column:` chip are published to the crossfilter as Mosaic clauses (`clauseMatch`, `clausePoints`), so the canvas and every chart follow the input. Emptying the input withdraws them. The **Add N to the subset** button and its ⌘Enter shortcut are gone, and so is the `addAll` translation: if you pass `translations.addAll`, delete it. A root with no `filterBy` now builds its own crossfilter with `crossfilterOver()`, so a clause on another relation of the same vertices crosses into the canvas. A page that hands `filterBy` a plain `Selection.crossfilter()` should switch to `crossfilterOver(graph)` to get the same behaviour.
