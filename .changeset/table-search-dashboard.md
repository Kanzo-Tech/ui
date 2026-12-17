---
"@kanzo-tech/analytics": patch
---

A dashboard table's search can filter the whole dashboard: a "Filter the whole dashboard" switch beside it publishes the search as a clause of the page's selection, so KPIs, charts and other tables follow it and the filter bar shows a chip that reads the condition — `name contains curie`, `year > 1900`. Turning the switch off takes it off the dashboard; removing the chip empties the search. The switch changes only when it is clicked. Like the rest of the selection, it is gone on reload.
