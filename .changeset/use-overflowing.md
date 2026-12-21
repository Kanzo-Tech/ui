---
"@kanzo-tech/ui": minor
---

`useOverflowing(ref, content)` is exported: true while the element's text is cut off by its own box,
measured whenever the box changes. `Editable`'s preview and the dashboard's truncated labels use it to
show the full text on hover only when part of it is hidden.
