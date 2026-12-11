import { defineConfig } from "vitest/config";

// jsdom: the parts render and the harnesses read their ARIA. A test that needs an engine takes
// `../test/engine.ts`'s, which answers through the test's coordinator and registers no files. What
// jsdom cannot do is lay out or resolve `color-mix(in srgb, var(--token) …)` — so these tests
// assert structure, ordering and arithmetic, and leave the pixels to the docs' browser harnesses.
export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["@kanzo-tech/testing/jsdom"],
    // 15 s for the userEvent tests under a loaded machine; `@kanzo-tech/ui`'s vite.config.ts has
    // the measurement that chose it.
    testTimeout: 15_000,
  },
});
