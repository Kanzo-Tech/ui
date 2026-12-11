import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const manifest = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as { dependencies: Record<string, string> };

/**
 * mosaic-core depends on DuckDB-WASM for its own `wasmConnector`, which `engine()` does not use; held
 * to the release `engine()` boots, the tree carries one copy instead of a second engine nothing boots.
 */
describe("the DuckDB-WASM pin", () => {
  it("is the release mosaic-core depends on", () => {
    // By path: mosaic-core's `exports` does not publish its package.json.
    const core = manifest("../node_modules/@uwdata/mosaic-core/package.json");
    expect(core.dependencies["@duckdb/duckdb-wasm"]).toBe(manifest("../package.json").dependencies["@duckdb/duckdb-wasm"]);
  });
});
