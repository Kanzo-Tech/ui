---
"@kanzo-tech/analytics": patch
"@kanzo-tech/testing": minor
---

**A timeline window brushed from end to end now stays, and filters** (`ChartTimeline`). It used to be cleared as soon as it covered every bar, and since a window sticks to the nearest bar edge, a drag begun or let go near either end of a short axis vanished. It now holds every bar, with its chip, and filters as any window does: rows without the column fall out of it, and over a graph a type without the column greys. A double click or the chip's × lets it go.

`TimelineHarness.brushAcross` is removed: a window over every bar now changes the range like any other, so `brush` covers it.
