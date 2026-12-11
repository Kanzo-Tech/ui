---
"@kanzo-tech/ui": minor
---

**`DetailTable` is a `DataTable`.** The rows under the selection are drawn with `/table`'s parts in
TanStack's server-side mode: DuckDB still sorts, pages and counts, and the header, sort button and
pager are the ones every other table uses. `/analytics` now needs `@tanstack/react-table`; install it
beside the other peers. A header click sorts ascending, then toggles the direction (it no longer
returns to unsorted). Every `DataTable` header now says `aria-sort` on its sorted column.
