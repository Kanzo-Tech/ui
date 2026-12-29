---
"@kanzo-tech/ai": minor
---

`Attachment` and `Attachments` are new: one file a message carries, compact, with a thin dashed border, its icon and short name muted and the rest of the name in a tooltip (`detail`). Give it `onRemove` in the composer and it draws a cross in the icon's place, shown on hover and keyboard focus and always on touch, which never covers the name. Put the composer's **+** first in `PromptInputHeader` (`Chat`'s `header`) and an `Attachment` per file after it, so the row under the field holds only the model and Send. Draw what a sent message carried with the same component, without `onRemove`, in a row of `Attachments`, from a data part through `Chat`'s `data`.
