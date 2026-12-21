---
"@kanzo-tech/mosaic": minor
"@kanzo-tech/graph": minor
---

`holdFirstDraw`, `firstDrawsPending` and `onFirstDraws` are gone from `@kanzo-tech/mosaic`. The graph canvas no longer waits for the charts on its page before it shows: each part appears when its own answer is drawn, and stays `aria-busy` until then. If you called them, delete the calls; there is no replacement.
