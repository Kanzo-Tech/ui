---
"@kanzo-tech/analytics": patch
"@kanzo-tech/testing": minor
---

`ChartTimeline`'s window behaves as Cosmograph's: brushed over every bar it filters nothing and is cleared, so a new range can always be drawn; a double click on the bars lets a window go; and the band keeps 5 px either side, so a window brushed to an end keeps its edge and rounded corners in view. `TimelineHarness` gains `clear()`, `brushAcross()` and `window()`.
