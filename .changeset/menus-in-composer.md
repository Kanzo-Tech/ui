---
"@kanzo-tech/ai": patch
"@kanzo-tech/ui": patch
---

A menu opened from a control in a `PromptInputHeader`, a `PromptInputToolbar` or an `InputGroupAddon`
stays open when you pick one of its items: a press inside the menu no longer moves the caret to the
field, which closed the menu (and a submenu before its item could be picked).
