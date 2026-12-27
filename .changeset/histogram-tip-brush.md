---
"@kanzo-tech/analytics": patch
---

**A brush no longer leaves a tip pinned over the chart** (every `ChartRoot` with a tip and a brush, the dashboard's histograms among them). Starting a brush pinned the tip of the bar it began on, and it stayed over the chart after the drag, the pointer gone, until the next click. A drag now lets it go; a click that does not move still pins it.
