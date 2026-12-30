---
"@kanzo-tech/ai": minor
---

`Chat`'s composer is a rounded box inset at the panel's foot, as Claude and T3 Chat draw theirs. `PromptInputTools` keeps its controls on one line instead of wrapping. `ModelSelector` is drawn as Claude's: its trigger is the model's name and a chevron, its *Local* or *Leaves the browser* badge and the `leaves` translation are removed, and its menu is one list, a line per model with a *Local* or *Cloud* badge (the new `cloud` translation) and who receives a question in the row's title, instead of a group per connection; the connection is named only where two serve the same model. `onManage` (and the `manage` translation) adds *Manage models…* at the end of the menu.
