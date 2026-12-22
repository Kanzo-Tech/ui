---
"@kanzo-tech/graph": minor
---

`GraphInspector` reads like a record card. A field is called by its name in words — `touristDwellings` and `tourist_dwellings` read "Tourist dwellings", the column's own name on hover — and a number is printed in the nearest `LocaleProvider`'s locale, right-aligned in even figures (a four-digit one, most often a year, ungrouped). The column the vertex is named by (`GraphRoot`'s `title`, which `useGraphPrefs()` answers from **Label by**) heads it and is no longer repeated among its values. Under them, a new **Relations** group: per edge type, the vertex across it by name — click to go there — or how many there are — click to select them on the canvas. A type reached twice is told apart by its edge (`Person → Knows`, `Person ← Knows`). One new word in `translations`: `relations`.
