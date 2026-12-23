---
"@kanzo-tech/theme": minor
"@kanzo-tech/ui": minor
---

The code editor's palette is quieter: hue now marks types, keywords and strings, plus literal values, string holes and references. Every other name is ink. A binding is `--foreground`, bold where it is declared. Columns, library calls and the standard library (`tags.standard(…)`) are `--muted-foreground`, and operators and punctuation are `--faint`. A `namespace`, which in fossil means an `@connection`, is bold in the link colour on a tinted ground, and a hole's `{` `}` (`special(brace)`) is bold in the number colour.

The syntax inks go from eight to five. `--syntax-function` is renamed `--syntax-link`, and `--syntax-variable`, `--syntax-property` and `--syntax-annotation` are removed. In a theme of your own, rename the first and delete the other three. Anything that read them should read `--syntax-link`, `--foreground` or `--muted-foreground` instead.
