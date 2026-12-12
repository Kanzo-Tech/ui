`@kanzo-tech/testing` is how a host tests a page built with Kanzo UI: a **harness** per component,
a class that finds it by its ARIA and drives it, run by Playwright in an end-to-end suite or by
Testing Library in a unit test.

## In the chain

It is the last link, and it imports none of the others. A harness knows a component by its roles,
its accessible names and its text, and what a graph canvas or a chart knows — where it draws — its
element says, so the same harness runs against whatever version of `@kanzo-tech/ui`,
`@kanzo-tech/analytics`, `@kanzo-tech/graph` and `@kanzo-tech/ai` the page loaded. The library's own
tests drive the components through it, so they exercise what a host relies on.

## Reference

[Angular CDK's component harnesses](https://material.angular.dev/cdk/test-harnesses/overview):
`getHarness`, `getAllHarnesses`, `rootElement`, `locatorFor`, `TestElement` and its operations keep
CDK's names wherever CDK has the operation. A component is found in
[Testing Library's order of queries](https://testing-library.com/docs/queries/about#priority) — role,
then text, and CSS only where nothing accessible says it.
[The archived design page](https://github.com/Kanzo-Tech/ui/blob/fffe078/docs/content/docs/design/testing.mdx)
has why it is shaped this way.

## Installation

```sh
pnpm add -D @kanzo-tech/testing
```

Every peer is optional: `playwright-core` for its types (a suite on `@playwright/test` has it
already), `@testing-library/dom` and `@testing-library/react` for `@kanzo-tech/testing/dom`, and
`vitest` for the `@kanzo-tech/testing/jsdom` setup file.

## Example

```ts
import { ChartHarness, FilterBarHarness, GraphCanvasHarness, playwright } from "@kanzo-tech/testing";

const env = await playwright(page);
await page.goto("/archive");

const graph = await env.getHarness(GraphCanvasHarness);
await graph.ready();

const lon = await env.getHarness(ChartHarness.with({ title: "Count by Airport.lon" }));
await lon.brush({ x: [-125, -100] }); // in data, not in pixels

const bar = await env.getHarness(FilterBarHarness);
await expect.poll(() => bar.readout()).toBe("611 of 3,218 airports");
```
