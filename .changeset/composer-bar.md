---
"@kanzo-tech/ai": minor
---

`Chat`'s composer is a rounded box inset at the panel's foot, as Claude and T3 Chat draw theirs, and the questions to start from are pills under the empty state instead of above the composer (a boxed composer, which has no empty state, keeps them just above it). `PromptInputTools` keeps its controls on one line instead of wrapping. `ModelSelector` is drawn as Claude's: its trigger is the model's name and a chevron, its *Local* or *Leaves the browser* badge and the `leaves` translation are removed, and its menu is one list, each model over its connection and where a question to it goes, instead of a group per connection. `onManage` (and the `manage` translation) adds *Manage models…* at the end of the menu.
