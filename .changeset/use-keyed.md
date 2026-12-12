---
"@kanzo-tech/ui": minor
---

**`useKeyed(make, key)`** is on the root barrel: one value per key, returned by identity until the key
changes, so an object that is equal across renders (a relation written inline, a parsed spec) can be
a hook's dependency without silencing `react-hooks/exhaustive-deps`.
