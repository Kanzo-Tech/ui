`@kanzo-tech/ui` is the components every Kanzo product shares: Ark UI's behaviour, Shark UI's
names and parts, and tailwind-variants recipes over the tokens of `@kanzo-tech/theme`, exported flat
from one barrel.

## In the chain

The vocabulary the rest is drawn with. `@kanzo-tech/analytics`, `@kanzo-tech/graph` and
`@kanzo-tech/ai` build their parts from it; it depends on none of them, and names no Mosaic, DuckDB,
graph, model or session. Its root barrel never imports an optional peer, so `import { Button }`
works for everyone: the connected data table and the CodeMirror editors are subpaths of their own,
`/table` and `/editor`.

## Reference

[Ark UI](https://ark-ui.com) decides each control's behaviour — state, keyboard, accessibility —
and [Shark UI](https://shark.vini.one), the Ark-based set it is adopted from, decides what a thing is
called and which parts it has. Appearance is [tailwind-variants](https://www.tailwind-variants.org)
on [Tailwind CSS v4](https://tailwindcss.com); the data table's column model is
[TanStack Table](https://tanstack.com/table)'s and the editor is
[CodeMirror 6](https://codemirror.net)'s extensions.

## Installation

```sh
pnpm add @kanzo-tech/ui react react-dom lucide-react tailwindcss
```

```css title="app/globals.css"
@import "tailwindcss";
@import "@kanzo-tech/ui/tailwind.css";
```

`@kanzo-tech/theme` comes with it. The entry is Tailwind source, not compiled CSS: your build
compiles it once, with your own utilities, against the same tokens. `@tanstack/react-table` is the
optional peer of `@kanzo-tech/ui/table`, and the `@codemirror/*` packages with `@lezer/highlight`
are those of `@kanzo-tech/ui/editor`.

## Example

```tsx
import { Button, KanzoThemeProvider } from "@kanzo-tech/ui";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <KanzoThemeProvider>
          <Button>Get started</Button>
          {children}
        </KanzoThemeProvider>
      </body>
    </html>
  );
}
```
