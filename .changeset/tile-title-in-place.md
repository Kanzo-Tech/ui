---
"@kanzo-tech/analytics": minor
---

A dashboard tile's title is now renamed on the tile itself, with kanzo-ui's `Editable`: press the title, type, then Enter to keep or Escape to undo. The tile editor no longer has a *Title* field. Emptying the title, or leaving the one the tile is given, keeps no title of its own, so it follows the tile's fields again. `ChartCard` and `DashboardStat` take `onChange`, which saves the renamed tile; without it the title is plain text, as before. On a `Dashboard` with `onChange`, every tile can be renamed.
