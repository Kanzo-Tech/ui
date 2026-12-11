---
"@kanzo-tech/analytics": minor
"@kanzo-tech/ui": major
"@kanzo-tech/ai": minor
---

**The charts are a package: `@kanzo-tech/analytics`.** `@kanzo-tech/ui/analytics` is gone. Install
the new package and change the import; every name in it is the same:

```sh
pnpm add @kanzo-tech/analytics
```

```diff
- import { Dashboard, FilterBar, MosaicProvider } from "@kanzo-tech/ui/analytics";
+ import { Dashboard, FilterBar, MosaicProvider } from "@kanzo-tech/analytics";
```

Its peers are the ones `/analytics` had, now required: `@kanzo-tech/ui`, `@kanzo-tech/mosaic`,
`@kanzo-tech/graphar`, `@uwdata/vgplot`, `@uwdata/mosaic-plot`, `@tanstack/react-table` and
`valibot`. `@kanzo-tech/ui` no longer names Mosaic, vgplot, `valibot` or `@kanzo-tech/graphar`
as peers, so a host that only draws components can drop them. `@kanzo-tech/ai/data` takes
`@kanzo-tech/analytics` as an optional peer.
