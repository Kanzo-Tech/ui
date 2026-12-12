`@kanzo-tech/navigation` asks before somebody leaves a page with unsaved changes: one hook,
`useBlocker`, in TanStack Router's shape, and a `/next` door for the two App Router navigations the
browser cannot see in time.

## In the chain

Beside it rather than in it: nothing here draws, reads data or depends on another Kanzo package.
A page whose state lives in `@kanzo-tech/ui`'s forms or `@kanzo-tech/analytics`' dashboard spec
guards it with this hook, and the dialog it asks with is the product's own `AlertDialog`, in the
product's own words. [The philosophy](https://kanzo-tech.github.io/ui/docs/philosophy#where-specificity-is-allowed-to-live)
puts *any router integration* in the products, which is why it is a package of its own.

## Reference

[TanStack Router's `useBlocker`](https://tanstack.com/router/latest/docs/framework/react/api/router/useBlockerHook),
option for option, over the browser's own
[Navigation API](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API) and
`beforeunload`. **Nothing is patched**: no `history.pushState`, no router internals, no
document-level click capture. Every navigation is cancelled through a public API or documented as
not covered. [The archived design page](https://github.com/Kanzo-Tech/ui/blob/fffe078/docs/content/docs/design/navigation.mdx)
has why it exists at all, rather than a paragraph telling a host it cannot be done.

## Installation

```sh
pnpm add @kanzo-tech/navigation
```

React 19 is its one required peer; `next` 15.3 or later is an optional one, for `/next` alone.

## Example

```tsx
import { useBlocker } from "@kanzo-tech/navigation";
import { Link, useRouter } from "@kanzo-tech/navigation/next";

const blocker = useBlocker({ shouldBlockFn: () => true, disabled: !dirty, withResolver: true });
// blocker.status === "blocked": draw your AlertDialog; blocker.proceed() leaves, blocker.reset() stays.
```
