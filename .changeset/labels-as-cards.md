---
"@kanzo-tech/theme": minor
"@kanzo-tech/ui": minor
"@kanzo-tech/graph": minor
---

A choice preference no longer takes `ordered`, and `<Pref>` no longer draws a stepped slider: every listed choice is a row of cards. The graph's **Labels** (`graph.labels`) is now cards like Marks and Edges, each with a picture of how much text it draws. A section of your own that declared `ordered: true` fails `validateSection`'s type: remove the key, and give the choice a specimen if its options are told apart by sight.
