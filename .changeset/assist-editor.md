---
"@kanzo-tech/ui": minor
"@kanzo-tech/ai": minor
---

**`@kanzo-tech/ui/editor`**: `inlineSuggestion` draws ghost text at the caret of a `CodeEditor`, from
any `suggest` you give it — whole or streamed — taken with Tab, a word at a time with Ctrl/⌘+→, and let
go with Esc. `requestInlineSuggestion` asks now, `acceptInlineSuggestion` takes it from your own
control, and `inlineSuggestionAt` reads what is showing.

**`@kanzo-tech/ai`**: ghost text has moved from `Assist` to `AssistEditor`, from the new
`@kanzo-tech/ai/editor`. Where you wrapped a `Textarea` in `Assist` for a continuation at the caret,
write `<AssistEditor label="…" description="…" value={…} onValueChange={…} />` inside the same
`AssistProvider`, and install `@kanzo-tech/ui/editor`'s CodeMirror peers. `Assist` around a
`Textarea` now offers whole values under it, as around an `Input`. The alternatives at one point
(Alt+] / Alt+[) and the `nextKey` translation are gone.
