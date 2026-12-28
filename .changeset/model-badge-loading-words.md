---
"@kanzo-tech/ai": patch
---

`ModelBadge` no longer shows the engine's progress line while a model loads. Under the bar the popover now says what the wait is: the first time the model downloads to the device, and after that it loads from the browser's cache. `load.text` is still accepted but is not shown.
