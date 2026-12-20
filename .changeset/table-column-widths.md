---
"@kanzo-tech/analytics": patch
---

A dashboard table's columns are resized by dragging the end edge of their header, or with the arrow keys once it has focus; double-clicking the edge sizes the column to its content again. The widths are saved with the dashboard, as `widths` on a table tile (a column's width in CSS pixels, by column; optional, so a saved dashboard without it is unchanged). `DetailTable` takes them as `widths` and reports them through `onWidthsChange`, and a tile view takes `onChange` for a change made on the view itself.
