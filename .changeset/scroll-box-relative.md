---
"@kanzo-tech/ui": patch
---

`ShellMain` and `SectionBody` are now `relative`. Before, an absolutely positioned element inside them, such as a screen-reader label or a pagination's "More pages", could escape the scroll box and add empty scroll space to the page around it. If you placed something absolutely against an element outside `ShellMain` or `SectionBody` from inside one of them, it now positions against the scroll box instead.
