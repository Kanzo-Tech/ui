---
"@kanzo-tech/mosaic": patch
---

The browser engine reads `s3://` and `https://` again. Since 0.53.0 every such read failed with
`HTTP Error: ETag on reading file "…" changed after it was opened: the server rejected "…"`. The
engine now reads without an ETag condition, as it did before DuckDB 2.0. Nothing to edit.
