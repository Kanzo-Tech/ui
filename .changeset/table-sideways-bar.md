---
"@kanzo-tech/ui": patch
---

A `Table` (and so a `DataTableContent`) wider than its box now shows its horizontal scrollbar for as long as the columns do not fit, including where the system hides scrollbars at rest (macOS), and the last row clears the bar. A table that fits draws no bar. The scroll region is a `ScrollArea` inside the `table-wrapper`; a header pinned to the enclosing region (`stickyHeader` without `maxHeight`) is unchanged. Nothing to edit.
