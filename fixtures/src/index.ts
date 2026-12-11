import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ConsoleLogger, LogLevel, NODE_RUNTIME, createDuckDB, type DuckDBBindings } from "@duckdb/duckdb-wasm/blocking";
import { attach, type Engine, type Graph, type Table } from "@kanzo-tech/graphar";

/**
 * **The fixture graphs, and the one door a test reaches them through.** Each is a sample of a dataset
 * — the Nobel laureates, OpenFlights' airports and routes, LDBC SNB — or the toy graph a test counts
 * by hand in global ids, written to a GraphAr graph by fossil's executor (`write.mjs`) and checked in
 * under `graphs/<name>/graph/`, then attached here the
 * way a page attaches one: `@kanzo-tech/graphar`'s `attach`, on DuckDB-WASM, in this
 * process. What a test reads is what the writer wrote and what the attach made of it; nothing is
 * stated by hand (`/docs/design/testing#a-test-reads-from-one-real-engine-and-a-models-test-replays-a-recording`).
 */
export type FixtureGraph = "nobel" | "openflights" | "snb" | "toy";

const require = createRequire(import.meta.url);

/**
 * **One database per test file, instantiated when this module is imported.** Compiling DuckDB-WASM
 * is the cost here, not an attach: about 0.3 s alone, and several seconds when every package's suite
 * runs at once on a CI runner's few cores. Paid inside a test, it landed on whichever ran first and
 * pushed it past vitest's 5 s budget. Top-level `await` pays it while the file is collected, before
 * any test's clock starts, and only in the files that import this module.
 */
export const database: DuckDBBindings = await createDuckDB(
  (() => {
    const dist = dirname(require.resolve("@duckdb/duckdb-wasm"));
    return {
      base: { mainModule: resolve(dist, "duckdb-base.wasm"), mainWorker: resolve(dist, "duckdb-node-base.worker.cjs") },
    };
  })(),
  new ConsoleLogger(LogLevel.ERROR),
  NODE_RUNTIME,
);
await database.instantiate(() => {});

/**
 * The blocking connection every engine of this file answers through. DuckDB-WASM's Node runtime
 * reads and writes through the file system, so a path is a name `read_parquet` reads.
 */
export const connection = database.connect();

/**
 * **Parquet is the engine's own build, loaded by path.** DuckDB-WASM 2.0 links no `parquet` into its
 * Node build either, and autoloading would fetch one from extensions.duckdb.org that nothing pins. So
 * this loads the file `@kanzo-tech/mosaic`'s build fetched and pinned by hash
 * (`packages/mosaic/scripts/extensions.mjs`) — the bytes a page loads — and turns autoloading off, as
 * `engine()` does. It is read from the workspace, not resolved as a dependency: this package is never
 * published, and `@kanzo-tech/mosaic` already depends on it for its tests.
 */
{
  const parquet = join(
    dirname(fileURLToPath(import.meta.url)),
    "../../packages/mosaic/extensions/wasm_eh/parquet.duckdb_extension.wasm",
  );
  if (!existsSync(parquet)) throw new Error(`${parquet} is missing: run \`pnpm --filter @kanzo-tech/mosaic build\``);
  // The Node glue reads a path with `XMLHttpRequest` when the global exists, and jsdom's refuses a
  // synchronous request; without it the glue reads the file. So the global is taken away for the
  // `LOAD`, which a `jsdom` test file importing this module runs too.
  const host = globalThis as { XMLHttpRequest?: unknown };
  const xhr = host.XMLHttpRequest;
  host.XMLHttpRequest = undefined;
  try {
    connection.query("SET autoload_known_extensions = false");
    connection.query(`LOAD '${parquet}'`);
  } finally {
    host.XMLHttpRequest = xhr;
  }
}

/** Where the graph `name` is on disk: the directory holding its `fossil.graph.yml`. */
export function graphOf(name: FixtureGraph): string {
  // A path, not `new URL(…, import.meta.url)`: under jsdom `URL` is jsdom's, which Node's
  // `fileURLToPath` does not read.
  return join(dirname(fileURLToPath(import.meta.url)), "..", "graphs", name, "graph");
}

/**
 * An `Engine` over {@link connection}, recording every statement it is sent. The blocking
 * connection answers before an abort could land, so it reads the signal either side of the statement.
 */
export function queryable(): Engine & { readonly sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    async query(sql, { signal }) {
      signal.throwIfAborted();
      sent.push(sql);
      const table = connection.query(sql) as unknown as Table;
      signal.throwIfAborted();
      return table;
    },
  };
}

let attached = 0;

/**
 * Attaches the fixture graph `name` through `engine` under a catalog of its own — a fresh name each
 * call, so a test that alters one leaves the next untouched — resolving each of the graph's files to
 * its path on disk, and answers the `Graph` a page reads.
 */
export function attachFixture(name: FixtureGraph, engine: Engine): Promise<Graph> {
  const root = graphOf(name);
  return attach(engine, `${name}${++attached}`, (paths) => paths.map((path) => join(root, path)), { entry: "fossil.graph.yml" });
}
