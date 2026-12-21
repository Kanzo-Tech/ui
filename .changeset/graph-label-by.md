---
"@kanzo-tech/graph": minor
---

The graph's preferences have a **Label by** choice (`graph.title-by`), offered from the graph's columns and starting at `name`. `useGraphPrefs()` now answers it as `title`: pass it to `GraphRoot` (`title={title}`) and the labels, the hover card, the inspector's heading and search's free text read that column instead of the vertex's IRI. A host whose graphs name their vertices by another column starts its users there with a tenant policy, `{ graph: { "title-by": { default: "label" } } }`. A host that passes its own `title` is unchanged.
