---
"@kanzo-tech/ai": minor
---

Ask looks for the values a question names among every value of the graph's text properties, not
among the six commonest of each: *born in Japan* reaches `Country.name = Japan` however rare Japan is,
*Economic Sciences* is found as a run of words, *Stanford* inside *Stanford University*, and *Chemestry*
as *Chemistry*. The model is shown each value with the words it was found by. `AskContext` gains
`found`, a list of the new `AskFound`: a host that builds an `AskContext` itself adds `found: []`.
