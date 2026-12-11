#!/usr/bin/env node
/**
 * Puts the DuckDB extensions `engine()` loads beside this package, so they come from the host's own
 * origin rather than from extensions.duckdb.org at runtime: `parquet`, the reader of a corpus and of
 * `loadParquet`; `httpfs`, the reader of `s3://` and of a URL named in SQL; and `json`, the reader of
 * a JSON source a profile or a query names (`read_json_auto`, `loadJSON`). DuckDB-WASM builds none of
 * them in: its only statically linked extension is `core_functions`.
 *
 * **Fetched at build, never committed.** The binaries ride the npm tarball (`files` lists
 * `extensions/`) and the host's bundler emits them as assets through `new URL(…, import.meta.url)` in
 * `src/engine.ts` — the same idiom `@fossil-lang/corpus` uses for its own `.wasm`. Git holds only the
 * pin below.
 *
 * **Pinned by hash, because this is executable code.** DuckDB also verifies its own signature on
 * `LOAD`, but that says who built it, not that it is the build we tested. When upstream re-uploads an
 * extension for the same DuckDB version the build fails here, and re-pinning is a decision.
 *
 * `wasm_eh` only: it is the platform of DuckDB-WASM's `base` bundle, the one `engine()` boots, so a
 * `wasm_threads` build would be bytes no page can load. `base` needs WebAssembly exceptions, which
 * every engine has shipped since 2022; the `mvp` bundle that did without them left DuckDB-WASM with 2.0.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * `duckdbWasm` is the DuckDB-WASM release this package depends on, and `duckdb` the library version
 * that release reports (`SELECT library_version FROM pragma_version()`), which is the directory
 * extensions are published under. `extensions.test.mjs` fails when a dependency moves and this does not.
 * `extensions` is each one's sha256 per platform.
 */
export const PIN = {
  duckdbWasm: "1.33.1-dev114.0",
  duckdb: "v2.0.0",
  extensions: {
    parquet: { wasm_eh: "d8dc437687baa417b55a2ed4d251f6c2fe92732cc7d8f7904845b63e7627ac7b" },
    httpfs: { wasm_eh: "925f97b32cfc434b83b190ff679b0836e2ff0d08e96b37620368109395267618" },
    json: { wasm_eh: "0d4e36ac68c53809c27a4f1e7801142409b2735ad2f7cb7f8b09b8db8d558984" },
  },
};

const REPOSITORY = "https://extensions.duckdb.org";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "extensions");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function ensure(extension, platform, expected) {
  const file = join(root, platform, `${extension}.duckdb_extension.wasm`);
  const held = await readFile(file).catch(() => null);
  if (held && sha256(held) === expected) return;

  const url = `${REPOSITORY}/${PIN.duckdb}/${platform}/${extension}.duckdb_extension.wasm`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const actual = sha256(bytes);
  if (actual !== expected) {
    throw new Error(`${url} is not the pinned build: sha256 ${actual}, pinned ${expected}`);
  }
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, bytes);
  console.log(`extensions: ${PIN.duckdb}/${platform}/${extension} (${(bytes.byteLength / 1024).toFixed(0)} kB)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await Promise.all(
    Object.entries(PIN.extensions).flatMap(([extension, builds]) =>
      Object.entries(builds).map(([platform, hash]) => ensure(extension, platform, hash)),
    ),
  );
}
