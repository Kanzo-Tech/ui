---
"@kanzo-tech/analytics": minor
---

A bar chart tile takes `top`, how many bars it keeps (those its measure ranks first), and `sort`,
`{ by: "value" | "label", dir: "asc" | "desc" }`, the order it draws them in. Either is refused on any
other chart type. With `top` unset it keeps the 12 bars it drew before. Its subtitle now says how many
of all the values it shows, *12 of 3205 values*. The tile editor has a pick for each.
