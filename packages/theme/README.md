`@kanzo-tech/theme` is the themes and the preferences a person layers over them: a theme is one
hand-written block of CSS that carries one mode, and four families ship, each a day theme and a
night one.

## In the chain

Under `@kanzo-tech/ui`, which depends on it and whose stylesheet already pulls in its `tokens.css`
and `themes.css`; every package that draws reads its tokens. It ships no components: CSS, the
catalogue and the declared axes as data, and the contrast floors every theme is held to.
`KanzoThemeProvider` and `PreferencesSections`, in `@kanzo-tech/ui`, write and offer what it
declares.

## Reference

[Tailwind CSS v4](https://tailwindcss.com/docs/theme)'s `@theme` and
[Shark UI](https://shark.vini.one)'s token vocabulary (`--background`, `--primary-foreground`,
`--radius-box`), with GitHub's Appearance model for the choice: a light theme, a dark theme, and
which side to wear. Every theme clears [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/#contrast-minimum),
its syntax inks included, and a guard fails on one that does not.

## Installation

```sh
pnpm add @kanzo-tech/ui   # brings @kanzo-tech/theme
```

```css title="app/globals.css"
@import "tailwindcss";
@import "@kanzo-tech/ui/tailwind.css";
```

`@kanzo-tech/theme/tokens.css`, `/themes.css` and `/themes/<name>.css` are there for tooling, the
last so a product can import a subset of the catalogue.

## Example

```tsx
import { themeIndex } from "@kanzo-tech/theme";
import { KanzoThemeProvider, PreferencesSections } from "@kanzo-tech/ui";

// Every family but lofi, compact by default; the person picks the rest.
<KanzoThemeProvider themes={themeIndex.filter((t) => t.family !== "lofi")} defaults={{ density: "compact" }}>
  <PreferencesSections />
</KanzoThemeProvider>;
```
