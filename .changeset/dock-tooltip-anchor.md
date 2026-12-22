---
"@kanzo-tech/ui": patch
---

A `ShellDockItem`'s tooltip opens beside its icon. It opened at the viewport's top-left corner: the toggle's `id` wins the item's `asChild` chain, so the tooltip found no trigger of its own to place itself against. `ShellDockSwitcher` now names its items (`ids.item`) and tells each tooltip its item's id. Nothing to edit; an `ids.item` you pass is still used.
