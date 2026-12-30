---
"@kanzo-tech/ai": patch
---

`askAgent` no longer fails when the first call is stopped and a second one starts at once, as React's strict mode does when it mounts a component twice. The graph's commonest values are read once and shared, and each call's own signal stops only that call.
