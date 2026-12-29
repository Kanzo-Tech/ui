---
"@kanzo-tech/ai": minor
---

`ModelBadge` is removed, with `ModelBadgeProps`, `ModelBadgeTranslations` and `ModelLoad`. It showed a model downloading into the page, and no model runs in the page any more: a model is reached over the network, so there is no load to show. Remove it. A failed call is drawn by `Chat`.
