---
"@kanzo-tech/analytics": minor
---

`@kanzo-tech/analytics` ships a stylesheet entry, as `@kanzo-tech/graph` and `@kanzo-tech/ai` do.
Add it after `@kanzo-tech/ui`'s:

```css
@import "@kanzo-tech/analytics/tailwind.css";
```

Without it, utilities only the charts write are never generated. `ChartTimeline` drew its bars and
stayed invisible, because its band waits at `opacity-0` for `data-drawn:opacity-100`.
