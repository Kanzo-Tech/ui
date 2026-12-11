---
"@kanzo-tech/analytics": minor
"@kanzo-tech/ui": minor
---

**`DetailTable` is a `DataTable`.** The rows under the selection are drawn with `/table`'s parts in
TanStack's server-side mode: DuckDB still sorts, pages and counts, and the header, sort button and
pager are the ones every other table uses. A header click sorts ascending, then toggles the
direction (it no longer returns to unsorted). Every `DataTable` header now says `aria-sort` on its
sorted column.
