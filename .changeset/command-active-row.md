---
"@kanzo-tech/ui": patch
---

`CommandItem` no longer fills a picked row: only the active row is filled, so with several picked under `multiple` you can still see which one Enter acts on. Mark a picked row with a check of your own. `comboboxItemVariants` takes `selection: "fill" | "mark"`; `ComboboxItem` keeps `fill`.
