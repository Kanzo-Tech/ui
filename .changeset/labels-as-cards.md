---
"@kanzo-tech/theme": minor
"@kanzo-tech/ui": minor
"@kanzo-tech/graph": minor
---

A choice preference no longer takes `ordered`, and `<Pref>` no longer draws a stepped slider: every listed choice is a segmented set, like Marks and Edges (see the Settings note). A section of your own that declared `ordered: true` fails `validateSection`'s type: remove the key.
