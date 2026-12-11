---
"@kanzo-tech/ai": minor
---

**An oracle answers a `Finding`.** `@kanzo-tech/ai/task` no longer exports `Diagnostic` or its own
`Finding`: what an oracle found wrong is `@kanzo-tech/ui`'s `Finding<string>`, with a JSON Pointer
into the artefact as its `place` (`""` for the whole of it), so a refused proposal draws in
`Findings` as it is. A refused `Verdict` carries `findings` instead of `diagnostics`.

```diff
- (value) => ({ code: "not-a-question", message: "a question ends in ?", at: "/text" })
+ (value) => ({ severity: "violation", rule: { id: "not-a-question", label: "Not a question" }, place: "/text", message: "a question ends in ?" })
```

```diff
- verdict.diagnostics.map((d) => d.message)
+ verdict.findings.map((f) => f.message)
```
