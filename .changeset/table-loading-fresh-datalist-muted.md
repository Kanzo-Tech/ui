---
"@kanzo-tech/ui": minor
---

`DataTableContent` takes `loading`, which keeps the header and shows skeleton rows (one cell per visible column) in place of the body, and `isRowFresh`, which marks a row just added with `data-fresh` and a wash that fades when the predicate stops returning `true`. `DataList` takes `variant="muted"` for a record set apart from the page around it. Nothing to edit.

`FileUploadDropzone` takes `variant="region"` for a panel that also takes a drop, such as a list of what is already uploaded: its children lay out from the start, the dashed edge stays, and it no longer lights up under the pointer. The default, `"prompt"`, is unchanged.
