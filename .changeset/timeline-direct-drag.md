---
"@kanzo-tech/analytics": patch
---

**A timeline window brushed straight onto the bars holds whole years** (`ChartTimeline`, and the graph's timeline). A drag that began without the pointer first resting on the chart — a page reloaded under it, a quick gesture onto the bars — was not stuck to the bars' edges: its chip read *2013.0 – 2016.5* and its filter left out the first bar, while the readout said *2013 – 2017*. Every drag now sticks to the edges, as a slow one did.
