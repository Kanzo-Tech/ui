import { AsyncDuckDB, DuckDBDataProtocol, VoidLogger } from "@duckdb/duckdb-wasm";
import { Problem, isProblem, until, within } from "@kanzo-tech/shared";
import { Coordinator, decodeIPC, type Connector } from "@uwdata/mosaic-core";
import { isSecret, redact } from "./redact.js";

/**
 * An answer: the Arrow table mosaic-core decodes, flechette's, which `@kanzo-tech/graphar`'s
 * `Table` is a part of. Not exported, since `Table` is `@kanzo-tech/ui`'s component, and never
 * written out: the class is mosaic-core's.
 */
type Table = ReturnType<typeof decodeIPC>;

/**
 * The page's one database: a DuckDB-WASM instance, the Mosaic `Coordinator` over it — private, see
 * {@link internalCoordinatorOf} — and the file registry, owned in one place.
 *
 * **One per document, because vgplot has one.** `MosaicProvider` registers its coordinator as
 * vgplot's process-wide active one, so a second coordinator on the page is a second database the
 * last-mounted chart wins. Every host wrote the same memoised boot to avoid it — three in these
 * docs, one in a host app, one in fossil's playground — and none of them owned the registry beside
 * it.
 *
 * **The registry is the part that was missing.** DuckDB-WASM refuses to register a name a second
 * time under a different URL (`File already registered`), and answers only when the URL is
 * identical. A signed URL is different on every signing, so the second visit to the same data threw.
 * `registerFiles` is the one place that knows what is behind a name: the same URL is a no-op, a new one drops
 * the old lease and registers the new. That indirection is also why the registry is kept rather than
 * reading `https://…` directly — a view names a stable file, and only the lease behind it rotates.
 *
 * **It reads `s3://` from boot.** DuckDB's `httpfs` is loaded before the engine is handed out, so a
 * reader that holds a credential scoped to a prefix makes it readable with one statement through
 * `query` — `CREATE OR REPLACE SECRET … (TYPE s3, …, SCOPE 's3://bucket/prefix/')` — and names the
 * objects by their own URLs. There is no method for it: the secret is SQL, and `query` is the door.
 *
 * **It reads Parquet and JSON from boot.** `parquet` is loaded before `httpfs`, since every graph is
 * Parquet and the boot sets its footer cache; `json` after them, for `read_json_auto` — a JSON source a
 * profile or a query names, and `loadJSON`. DuckDB-WASM builds in none of the three: its one statically
 * linked extension is `core_functions`.
 *
 * **The code is the page's own; the extensions are DuckDB's.** DuckDB-WASM's worker and module are
 * named with `new URL(…, import.meta.url)`, so the host's bundler emits them as assets and the page
 * loads them from its own origin: `script-src 'self'` and `worker-src 'self'`. The three extensions
 * are `LOAD`ed by name from DuckDB's own repository, extensions.duckdb.org, for the DuckDB version
 * this package pins, and DuckDB verifies each one's signature before it runs it — so the page's
 * `connect-src` names that origin beside its storage. They are not shipped here because DuckDB 2.0
 * loads an extension only from a file named `<name>.duckdb_extension.wasm`, which a bundler that
 * hashes its assets never serves; a repository is how DuckDB-WASM self-hosts one
 * (`DuckDBConfig.extensionRepository`). Autoloading is off: a function from an extension nobody
 * loaded fails with DuckDB's own error naming it, instead of a fetch nothing asked for, and the fix
 * is a name in {@link EXTENSIONS}.
 *
 * It satisfies fossil's `Engine` and `@kanzo-tech/graphar`'s `Engine` structurally; this
 * package depends on neither. Its answer is {@link Table}.
 *
 * **It is `@kanzo-tech/mosaic/engine`, not the root**, so a page that only draws from a host-supplied
 * engine imports no DuckDB (`design/engine`, *Two entries, one direction*).
 */

export interface Engine {
  /**
   * One statement, answered in columns as DuckDB-WASM produced them — nothing turns them into
   * objects.
   *
   * **It is the coordinator's connection**, for the charts, the graph and fossil's own statements —
   * the secret, the attach, the views. A second connection beside it made every read pay twice and
   * serialise against itself. The two doors take turns on it, one statement at a time, in the order
   * they asked.
   *
   * **It is not the coordinator's queue.** The statement goes to the coordinator's `Connector`
   * directly, in the same lane as the coordinator's own, and is decoded as the coordinator decodes,
   * because the queue batches every Arrow request behind
   * `requestAnimationFrame` — the consolidation the charts want — and a hidden tab never fires one:
   * fossil's attach waited forever there with no error, and a host's DDL sat behind chart batches.
   * Nothing is cached: these are statements with effects. A failure is `Problem` `engine/failed`,
   * DuckDB's message and the statement with every literal replaced by `?`.
   *
   * **An abort stops the statement.** While it runs, the signal interrupts it in DuckDB and the call
   * rejects with `signal.reason`; the connection answers the next statement as if it had never been
   * sent. While it waits its turn, it is never sent. Once it has finished, an abort is ignored and the
   * call resolves — there is nothing left to interrupt, as ADBC's `AdbcStatementCancel` finds nothing
   * to cancel. So a host that stops a read cannot rely on its side effects having happened or not: a
   * `DETACH` aborted mid-way may or may not have run.
   *
   * So a statement here does not wait for what the queue still holds. One that takes away what the
   * coordinator's clients read — a `DETACH`, a dropped view — runs only once nothing reads it: a
   * client that disconnects keeps its queued queries (mosaic-core's `disconnect` cancels nothing),
   * and they run after it. Release such a thing as a cache does, when it is collected some time
   * after its last reader went, never as its readers unmount.
   */
  query(sql: string, options: { readonly signal: AbortSignal }): Promise<Table>;
  /**
   * name → URL. The same URL is a no-op; a different one replaces the lease. The name has no scheme:
   * with `httpfs` loaded, `https://…` or `s3://…` in SQL is read by `httpfs` before the registry is
   * asked, so a lease under such a name is never consulted.
   */
  registerFiles(files: Record<string, string>): Promise<void>;
  /** Registers a copy of `bytes` under `name`, replacing whatever was there. */
  registerFileBuffer(name: string, bytes: Uint8Array): Promise<void>;
  /**
   * The bytes of the file a statement wrote under `name` — `COPY … TO 'name'` — which is how a host
   * gets out of the worker what DuckDB writes: Parquet chunks, a CSV. Ask once the statement that
   * wrote it has answered, and drop the file once it is read.
   * A file DuckDB does not have is `engine/failed`, DuckDB's message with `name` as the statement.
   */
  copyFileToBuffer(name: string): Promise<Uint8Array>;
  /**
   * Unregisters the names, and removes a file a statement wrote under one of them. A name the engine
   * does not hold is not an error.
   */
  dropFiles(names: readonly string[]): Promise<void>;
}

/**
 * DuckDB-WASM >= 1.30 downloads a lent file whole unless full reads are refused outright: its range
 * probe reads `Content-Length` where it meant `Content-Range` and falls through to a whole-file GET
 * (duckdb/duckdb-wasm#2228). Refused, it reaches its `HEAD` fallback and reads by range. Measured on
 * a 160 MiB Parquet file, a count, a point lookup and a max: 1.3 MiB in eight ranges with this, the
 * whole file in one GET without it.
 *
 * It governs `registerFiles` alone. `s3://` and a URL named in SQL go through `httpfs`, which reads by range
 * either way (the same queries: 1.8 MiB in four requests, flag or not). What still lends is a store
 * DuckDB-WASM has no extension for — Azure, reached by a SAS URL — and that is a URL which answers
 * `HEAD`, which the fallback needs.
 */
const RANGE_READS = { filesystem: { forceFullHTTPReads: false } };

/** Absolute, against the page: webpack under Next hands back a root-relative URL. */
const served = (asset: URL) => new URL(asset.href, location.href).href;

/**
 * DuckDB-WASM's `base` bundle. The worker and module are `@duckdb/duckdb-wasm`'s own, the release
 * this package pins, named by specifier as DuckDB-WASM documents for webpack: the bundler resolves it
 * to that dependency.
 *
 * **`base` alone, not `threads`, so there is no `selectBundle`.** `threads` runs only on a page that is
 * cross-origin isolated (COOP and COEP), and its pthread workers print the same credential headers
 * `worker/duckdb.worker.js` drops from the main one. What would reverse it: a host that serves itself
 * isolated, and the wrapper over the pthread worker beside it.
 */
function build() {
  return {
    mainModule: served(new URL("@duckdb/duckdb-wasm/dist/duckdb-base.wasm", import.meta.url)),
    mainWorker: served(new URL("@duckdb/duckdb-wasm/dist/duckdb-browser-base.worker.js", import.meta.url)),
  };
}

/**
 * What the boot loads, in order: `parquet`, the reader of every graph, before the setting that is
 * its; `httpfs`, the reader of `s3://` and of a URL named in SQL; `json`, for `read_json_auto` and
 * `loadJSON`. DuckDB-WASM builds in none of them: its one statically linked extension is
 * `core_functions`.
 */
const EXTENSIONS = ["parquet", "httpfs", "json"] as const;

/** A buffer is not a URL, so a held name never compares equal to a lent one. */
const HELD = Symbol("held");

/**
 * The slowest honest boot: the worker, ~34 MB of module and its extensions fetched over a slow link, then
 * instantiated. The figure and its argument are fossil's `design/failure`, G1.
 */
const BOOT_DEADLINE = 60_000;

/**
 * What DuckDB refusing `sql` is to a caller: `engine/failed`, whose `message` and `data.statement` are
 * DuckDB's message and the statement with every literal replaced by `?` (see {@link redact}); a
 * `CREATE SECRET` is not echoed at all. The original text is on no field, not on `cause`, and not on
 * the coordinator's logger, so what a host's `onFailure` hands to its telemetry carries no user's
 * value and no credential. A loss passes as it is.
 */
function failed(sql: string, error: unknown): Problem {
  if (error instanceof Problem) return error;
  if (isSecret(sql)) return new Problem("engine/failed", "CREATE SECRET failed");
  return new Problem("engine/failed", redact(error instanceof Error ? error.message : String(error)), {
    statement: redact(sql),
  });
}

/** A lane: each step starts when the one before it settled, and none starts once `alive` aborted. */
function inOrder(alive: AbortSignal) {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(step: () => Promise<T>): Promise<T> => {
    const run = tail.then(() => {
      alive.throwIfAborted();
      return step();
    });
    tail = run.catch(() => {}); // the caller holds `run`; the chain only orders the next step
    return run;
  };
}

/** The signal of a statement nobody will abort. */
const UNSIGNALLED = new AbortController().signal;

/**
 * **Mosaic's `Connector`, over one DuckDB-WASM connection, honouring the signal.** It is the adapter
 * between the two libraries and nothing more: the coordinator queues, consolidates, caches and decodes,
 * and DuckDB runs. It is written here rather than taken from mosaic-core because its `wasmConnector`
 * runs a statement with `runQuery`, one message nothing can interrupt, and ignores the `signal` the
 * coordinator hands it (mosaic-core 0.35.1) — and a crossfilter over a large graph is a stream of
 * statements made stale by the next brush.
 *
 * - **One statement at a time.** The coordinator sends up to 32 at once. DuckDB-WASM's pending-query
 *   protocol is several messages, and a second statement started on the connection ends the first, so
 *   the lane takes them in the order they were asked.
 * - **An abort stops the statement.** Aborted while it waits its turn, it is never sent. While it
 *   runs, the signal interrupts it in DuckDB and the call rejects with `signal.reason`; the connection
 *   answers the next statement as if it had never been sent. Once it has finished, an abort is ignored
 *   and the call resolves — there is nothing left to interrupt, as ADBC's `AdbcStatementCancel` finds
 *   nothing to cancel. The coordinator aborts on its `timeout` and its `clear()`; the engine's own door
 *   passes its caller's signal.
 * - **A worker that died rejects what it held.** `alive` aborts with the loss, and every step waiting
 *   or running rejects with it instead of waiting on a worker that will not answer.
 *
 * It is `startPendingQuery`, `pollPendingQuery` and `fetchQueryResults` on the bindings, which are
 * what `AsyncDuckDBConnection.send()` is made of, and `cancelPendingQuery`, which is `cancelSent()`;
 * the bytes are Arrow IPC, which the caller decodes with flechette. `send()` itself is not used: it
 * reads the result with apache-arrow, a different `Table` class, and measured in Node 22 on
 * DuckDB-WASM 1.33.1-dev57.0 (medians of 5-300 runs) it cost +1.4 ms on a trivial statement and +25% to
 * +95% at two million rows, where this path was within -13% to +11% of the one-message `runQuery`.
 */
function duckdbConnector(duckdb: AsyncDuckDB, connection: number, alive: AbortSignal): Connector {
  const turn = inOrder(alive);

  const read = async (sql: string): Promise<Uint8Array> => {
    let header = await duckdb.startPendingQuery(connection, sql, false);
    while (header == null) header = await duckdb.pollPendingQuery(connection);
    const parts = [header];
    for (;;) {
      let part = await duckdb.fetchQueryResults(connection);
      while (part == null) part = await duckdb.fetchQueryResults(connection);
      if (part.length === 0) break;
      parts.push(part);
    }
    const bytes = new Uint8Array(parts.reduce((total, one) => total + one.length, 0));
    let at = 0;
    for (const one of parts) {
      bytes.set(one, at);
      at += one.length;
    }
    return bytes;
  };

  const statement = (sql: string, signal: AbortSignal): Promise<Uint8Array> => {
    if (signal.aborted) return Promise.reject(signal.reason as Error);
    let running = false;
    const answered = turn(async () => {
      signal.throwIfAborted(); // aborted while it waited its turn: never sent
      running = true;
      const interrupt = () => void duckdb.cancelPendingQuery(connection).catch(() => {}); // a cancel that fails is a dead worker, which rejects the statement through `alive`
      signal.addEventListener("abort", interrupt, { once: true });
      try {
        return await until(read(sql), alive);
      } catch (error) {
        // A statement that failed or was interrupted on the signal's account is the signal's reason.
        throw signal.aborted ? signal.reason : failed(sql, error);
      } finally {
        signal.removeEventListener("abort", interrupt);
      }
    });
    return new Promise<Uint8Array>((resolve, reject) => {
      // Waiting, an abort ends the wait at once; running, the statement is interrupted and rejects itself.
      const leave = () => running || reject(signal.reason);
      signal.addEventListener("abort", leave, { once: true });
      answered.then(resolve, reject).finally(() => signal.removeEventListener("abort", leave));
    });
  };

  return {
    query: (async (request: { readonly type: string; readonly sql: string }, options?: { signal?: AbortSignal }) => {
      const bytes = await statement(request.sql, options?.signal ?? UNSIGNALLED);
      return request.type === "exec" ? undefined : bytes;
    }) as Connector["query"],
  };
}

/**
 * The worker's failure as the engine's: `engine/unavailable` while it boots, `engine/lost` after.
 * DuckDB-WASM 1.33's own `onError` logs a worker's `error` event and clears its pending requests
 * without settling them (still so in 1.33.1-dev129.0), so the engine listens on the worker it made
 * rather than on DuckDB-WASM; `messageerror` is one too, since a reply that cannot be read is a worker
 * that cannot be heard.
 */
function loss(event: Event, booted: boolean): Problem {
  const { message: said, error } = event as Partial<ErrorEvent>;
  const message = said || (booted ? "it stopped answering" : "it did not load");
  return booted
    ? new Problem(
        "engine/lost",
        `the DuckDB worker died: ${message}`,
        { reason: /memory|oom/i.test(message) ? "memory" : "worker" },
        { cause: error },
      )
    : new Problem("engine/unavailable", `the DuckDB worker failed: ${message}`, {}, { cause: error });
}

async function boot(forget: () => void): Promise<Engine> {
  let duckdb: AsyncDuckDB | undefined;
  try {
    return await within(BOOT_DEADLINE, (deadline) => start(forget, deadline, (made) => (duckdb = made)), {
      silent: (after) => new Problem("engine/unavailable", `DuckDB did not boot within ${after / 1000} s`, { after }),
    });
  } catch (error) {
    void duckdb?.terminate();
    if (isProblem(error) && error.code !== "engine/failed") throw error;
    throw new Problem("engine/unavailable", "DuckDB did not boot", {}, { cause: error });
  }
}

async function start(forget: () => void, deadline: AbortSignal, made: (duckdb: AsyncDuckDB) => void): Promise<Engine> {
  const { mainModule, mainWorker } = build();
  // DuckDB's worker inside ours, which drops the line it prints for every HTTP header it sends: an
  // `s3://` read's credential among them (`worker/duckdb.worker.js`).
  const wrapper = served(new URL("../worker/duckdb.worker.js", import.meta.url));
  const worker = new Worker(`${wrapper}#${encodeURIComponent(mainWorker)}`, { type: "module" });

  const alive = new AbortController();
  let booted = false;
  const die = (event: Event) => {
    if (alive.signal.aborted) return;
    alive.abort(loss(event, booted));
    if (!booted) return;
    forget();
    void duckdb.terminate();
  };
  worker.addEventListener("error", die);
  worker.addEventListener("messageerror", die);

  const duckdb = new AsyncDuckDB(new VoidLogger(), worker);
  made(duckdb);
  const live = <T>(call: Promise<T>) => until(call, alive.signal);

  await live(duckdb.instantiate(mainModule));
  await live(duckdb.open(RANGE_READS));
  const connection = (await live(duckdb.connect())).useUnsafe((_, id) => id);
  const connector = duckdbConnector(duckdb, connection, alive.signal);
  const exec = (sql: string) => connector.query({ type: "exec", sql }, { signal: deadline });

  await exec("SET autoload_known_extensions = false");
  for (const name of EXTENSIONS) await exec(`LOAD ${name}`);
  // Files are read lazily by range; caching their metadata is what keeps a pan from re-probing, and
  // caching Parquet footers is what keeps every tile read from re-reading one that grows with the
  // graph — 2.2× on a window's reads, measured in fossil on 2026-09-30.
  await exec("SET enable_http_metadata_cache = true");
  await exec("SET parquet_metadata_cache = true");
  await exec(`SET memory_limit = '${memoryLimit()}MiB'`);
  // DuckDB 2.0's httpfs pins a read to the ETag its HEAD answered, by `If-Match`. DuckDB-WASM's
  // XHR bridge sends every header value but `Authorization` through `encodeURI`, so the quoted
  // ETag leaves the page as `%22…%22`, no server matches it, and every `s3://` or `https://` read
  // answers 412 (duckdb/duckdb-wasm#2306). Off, a read goes out unconditioned, as it did before
  // 2.0. What would reverse it: a DuckDB-WASM release with duckdb/duckdb-wasm#2297, which sends
  // header values as they are (1.33.1-dev129.0, `next` on 2026-12-13, still encodes them).
  await exec("SET unsafe_disable_etag_checks = true");

  // No logger: its default is `console`, which is handed the failure with the statement in its message.
  const coordinator = new Coordinator(connector, { logger: null });

  const behind = new Map<string, string | typeof HELD>();

  // Registry changes run one at a time: two `registerFiles` calls on one name racing each other would each see the
  // old entry, and the second register would be refused.
  const serial = inOrder(alive.signal);

  const release = async (name: string) => {
    if (!behind.has(name)) return;
    await live(duckdb.dropFile(name));
    behind.delete(name);
  };

  const door: Engine = {
    // The connector itself, not the coordinator's queue: see `Engine.query`. `decodeIPC`'s defaults are
    // the coordinator's own: this engine sets no `ipc` options on it.
    query: (sql, { signal }) => connector.query({ type: "arrow", sql }, { signal }).then((bytes) => decodeIPC(bytes)),
    registerFiles: (files) =>
      serial(async () => {
        for (const [name, url] of Object.entries(files)) {
          if (behind.get(name) === url) continue;
          await release(name);
          await live(duckdb.registerFileURL(name, url, DuckDBDataProtocol.HTTP, false));
          behind.set(name, url);
        }
      }),
    registerFileBuffer: (name, bytes) =>
      serial(async () => {
        await release(name);
        // A copy, because DuckDB-WASM transfers the buffer to its worker and detaches the caller's.
        await live(duckdb.registerFileBuffer(name, bytes.slice()));
        behind.set(name, HELD);
      }),
    copyFileToBuffer: (name) =>
      serial(() => live(duckdb.copyFileToBuffer(name)).catch((error: unknown) => Promise.reject(failed(name, error)))),
    dropFiles: (names) =>
      serial(async () => {
        // What a statement wrote is in DuckDB's file system and not in the registry: DuckDB-WASM's own
        // `dropFile` removes it, and a name it never had is not an error to it either.
        for (const name of names) await (behind.has(name) ? release(name) : live(duckdb.dropFile(name)));
      }),
  };
  booted = true;
  return internalEngineOver(door, coordinator);
}

/**
 * **The coordinator is the engine's, and no host holds one** (`design/engine`, *One door*). It
 * is on the engine under a registered symbol rather than in a `WeakMap` for the reason `engine()`'s
 * slot is on `globalThis`: two copies of this package in one bundle must still agree on it, and a
 * `WeakMap` is one copy's. The symbol is on no type, so a host reading `engine.coordinator` finds
 * nothing; these two functions are the library's way in — `MosaicProvider` and the graph's client
 * reach the coordinator through the first, `engine()` and a test double attach it with the second.
 * They are exported because the library's other packages need them, and named `internal` because
 * nothing else should.
 */
const COORDINATOR = Symbol.for("@kanzo-tech/mosaic/coordinator");

/** Not API: the Mosaic coordinator inside `engine`, for the library's own Mosaic clients. */
export function internalCoordinatorOf(engine: Engine): Coordinator {
  const coordinator = (engine as { [COORDINATOR]?: Coordinator })[COORDINATOR];
  if (!coordinator) throw new TypeError("not an engine: it holds no coordinator — build one with engine()");
  return coordinator;
}

/** Not API: `engine` holding `coordinator`, whose connector must be the engine's own connection. */
export function internalEngineOver<E extends Engine>(engine: E, coordinator: Coordinator): E {
  Object.defineProperty(engine, COORDINATOR, { value: coordinator });
  return engine;
}

/**
 * DuckDB's memory limit, in MiB, set below WebAssembly's 4 GiB per-tab ceiling so that DuckDB spills
 * or refuses with its own out-of-memory error while the worker is still alive, instead of the tab
 * taking the worker. **Neither figure is measured.** The ceiling is DuckDB-WASM's documented one; the
 * 3 GiB cap and the half of the device's memory under it are a margin chosen by argument. The figure
 * `design/engine` wants is the peak heap of the graph benchmark at 200,000 vertices, which has
 * not been run. `navigator.deviceMemory` is Chromium's, rounded to a power of two and capped at 8
 * (GiB); where it is absent the cap alone stands.
 */
function memoryLimit(): number {
  const gib = (globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory;
  return Math.max(512, Math.min(3072, typeof gib === "number" && gib > 0 ? (gib * 1024) / 2 : 3072));
}

/**
 * Keyed on the document's global rather than on this module, so two copies of the package in one
 * bundle still share one database — which is the invariant, not the module identity.
 */
const KEY = Symbol.for("@kanzo-tech/mosaic/engine");

/**
 * The page's one engine, booted on first ask. A boot that fails is forgotten, so the next ask boots
 * again rather than inheriting the failure for the life of the page; so is an engine whose worker
 * died, which rejected what it held with `engine/lost`. The next ask is then a new object with an
 * empty database: whatever a host attached, registered or mounted lived in the dead worker. A
 * refcount keyed on the engine object — a `WeakMap` — starts again at zero for it, which is what makes
 * "ask again, attach again" correct without anything resurrecting state. A `signal` ends this caller's
 * wait, not the boot, which other callers may be waiting on.
 */
export function engine(options: { readonly signal?: AbortSignal } = {}): Promise<Engine> {
  const scope = globalThis as { [KEY]?: Promise<Engine> };
  let booting = scope[KEY];
  if (!booting) {
    const forget = () => {
      if (scope[KEY] === started) delete scope[KEY];
    };
    const started = boot(forget);
    scope[KEY] = booting = started;
    started.catch(forget); // the callers hold `started`; this only forgets it
  }
  return until(booting, options.signal);
}
