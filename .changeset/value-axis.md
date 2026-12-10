---
"@kanzo-tech/analytics": minor
---

A chart tile takes the value axis's `format` (`"integer"`, `"decimal"` or `"percent"`, also used by a
bar's hover box), `scale: "log"`, `min` and `max`, `zero: true` (a line or a scatter starting at 0)
and `legend` (`"top"`, `"right"`, `"bottom"` or `"none"`, for a chart with series). The spec refuses
what a chart cannot draw: a log scale on a histogram or a stack, a log scale from 0 or below, a minimum
on a stack, `min` not below `max`, `zero` on anything but a line or a scatter, and a legend without series. The tile editor has a
*Values, axes and legend* section, which greys out what the chart refuses.
