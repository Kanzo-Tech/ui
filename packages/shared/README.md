`@kanzo-tech/shared` is layer zero: the one failure every other package throws, `Problem`, and the
one bounded wait, `within`. It imports nothing, declares no dependency and no peer, touches no DOM,
and does nothing at import.

## In the chain

Under all of it. `@kanzo-tech/mosaic`'s engine, `@kanzo-tech/graph`, `@kanzo-tech/llm` and
`@kanzo-tech/auth` throw a `Problem`, and a host branches on its `code` wherever it catches one. A
server in another language reads the same registry and generates its own table, so a failure that
crosses the wire is the same `Problem` on both sides.

## Reference

[RFC 9457, Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457): `type` (a tag
URI derived from `code`), `title`, `status` and `detail` are the RFC's members, and `code`, `data`,
`help`, `related` and `cause` are its extension members. `toJSON()` is
`application/problem+json`. The codes are written once, in `problems.bnf`, published beside the code.

## Installation

```sh
pnpm add @kanzo-tech/shared
```

Every package that throws a `Problem` depends on it, so a host that imports one already has it.

## Example

```ts
import { isProblem, Problem, within } from "@kanzo-tech/shared";

try {
  await within(30_000, (signal) => e.query(sql, { signal }), {
    silent: (after) => new Problem("engine/unavailable", "The engine did not answer.", { after }),
  });
} catch (error) {
  if (isProblem(error, "engine/unavailable")) showRetry(error.message);
  else throw error;
}
```
