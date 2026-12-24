---
"@kanzo-tech/ai": minor
---

Ask looks for the values a question names among every value of the graph's text properties, not
among the six commonest of each: *born in Japan* reaches `Country.name = Japan` however rare Japan is,
*Economic Sciences* is found as a run of words, and *Chemestry* as *Chemistry*. A value is
found only when the question names it whole: *born* does not find *Max Born*. A sentence (a prize's
motivation) is no longer offered as a value. The model is shown each value with the words it was found by. `AskContext` gains
`found`, a list of the new `AskFound`: a host that builds an `AskContext` itself adds `found: []`.
