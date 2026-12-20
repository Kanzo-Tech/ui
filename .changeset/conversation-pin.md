---
"@kanzo-tech/ai": patch
---

`Conversation` keeps following the answer while it is scrolled towards the end: only the reader
scrolling up (wheel, touch, a key, the scrollbar) lets go of it. A smooth scroll heading down, or
`scrollIntoView` while a chart lays out, no longer leaves the answer clipped under the scroll button.
