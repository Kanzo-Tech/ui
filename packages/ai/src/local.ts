import { doesBrowserSupportWebLLM, webLLM, WebWorkerMLCEngineHandler, type WebLLMProgress } from "@browser-ai/web-llm";
import { type AppConfig, prebuiltAppConfig } from "@mlc-ai/web-llm";
import { extractReasoningMiddleware, type LanguageModel, wrapLanguageModel } from "ai";

import { Problem } from "@kanzo-tech/shared";
import type { ModelLoad } from "./model-load.js";

/**
 * **A model in the page**: `@browser-ai/web-llm`, the provider the AI SDK's documentation lists for
 * WebLLM, used as it is. What is ours is only what the provider does not do: read the models a host
 * serves from its own origin, say how the load stands to a screen that waits on it, and resolve a
 * model through one registry, so a test puts its double where production puts WebLLM.
 *
 * A subpath and not the barrel for the reason `/editor` and `/table` are subpaths of
 * `@kanzo-tech/ui`: the provider and WebLLM are optional peers.
 *
 * **What it no longer does, and why.** It held a structured answer to a JSON Schema in one layout of
 * its own, because WebLLM let the model write whitespace without end; WebLLM bounds it at 16 since
 * 0.2.89 (`compileJSONSchema(…, maxWhitespaceCnt = 16)` for `json_object`), so the schema goes to
 * the provider as it is. It queued calls one at a time, because `@browser-ai/web-llm` interrupts
 * the engine, not the call, when a waiting call is aborted; no screen here makes two calls at once
 * (Ask asks one question at a time, the Assistant one request), so the queue went. It refused a
 * generation cut off by the context; the AI SDK reports it as `rawFinishReason: "length"` from
 * `generateText`, and a cut-off JSON answer fails to parse whatever the finish says. What would
 * bring each back: WebLLM dropping the bound, a screen that asks twice at once, a streamed answer
 * whose cut must be told apart from its end (`usage.outputTokens === maxOutputTokens` tells it).
 * The fixes for the last two belong upstream, in the provider.
 */

export type { ModelLoad } from "./model-load.js";

/** One model in the registry: the model, and the load that makes it ready to answer. */
export interface LocalEngine {
  readonly model: LanguageModel;
  load(): Promise<void>;
}

/**
 * **The registry**, one per page, on `globalThis` under `Symbol.for("@kanzo-tech/ai/local")`, as
 * OpenTelemetry keeps its global provider: models registered by id — `@kanzo-tech/testing`'s doubles
 * — and nothing else. A global and not a module's variable, so a script that runs before the app's
 * own registers in the same one.
 */
interface Registry {
  languageModels: Map<string, LocalEngine>;
}

const registry = (): Registry =>
  ((globalThis as { [key: symbol]: Registry | undefined })[Symbol.for("@kanzo-tech/ai/local")] ??= { languageModels: new Map() });

export interface LocalModelSettings {
  /**
   * Where the models are served from: a directory holding WebLLM's `AppConfig` as `app-config.json`,
   * beside what it lists. Relative URLs in it are read against that directory. The first model listed
   * is the one `localModel()` asks. Without it, WebLLM's own prebuilt list, downloaded from Hugging Face.
   */
  baseURL?: string;
  /** The model to ask, by its `model_id` in the listing: the first listed when left out. */
  model?: string;
  /** The worker the engine runs in, whose script calls {@link serveLocalModel}. Without one, a long prefill blocks the page. */
  worker?: Worker;
}

let settings: LocalModelSettings | undefined;

/** Says where this page's models are served from, once, at the host's composition root, before anything asks one. */
export function configureLocalModel(next: LocalModelSettings): void {
  settings = next;
}

const unavailable = (message: string, reason: "webgpu" | "unserved") => new Problem("llm/unavailable", message, { reason });

/** The `AppConfig` served at `baseURL`, its URLs absolute: WebLLM reads them from its worker, where a relative one means another place. */
async function appConfig(baseURL: string): Promise<AppConfig> {
  const base = new URL(baseURL.endsWith("/") ? baseURL : `${baseURL}/`, globalThis.location?.href);
  const at = new URL("app-config.json", base);
  const response = await fetch(at);
  if (!response.ok) throw unavailable(`This page serves no models: ${at.href} answered ${response.status}`, "unserved");
  const config = (await response.json()) as AppConfig;
  if (!config.model_list?.length) throw unavailable(`This page serves no models: ${at.href} lists none`, "unserved");
  return {
    ...config,
    model_list: config.model_list.map((record) => ({ ...record, model: new URL(record.model, base).href, model_lib: new URL(record.model_lib, base).href })),
  };
}

/** The page's engine: a registered double, else WebLLM on the first model the host serves. Made once. */
let engine: Promise<LocalEngine> | undefined;
function resolve(): Promise<LocalEngine> {
  if (engine) return engine;
  const made = make();
  engine = made;
  made.catch((error: unknown) => {
    engine = undefined; // Asked again, it is asked afresh: a network that failed may answer next time.
    publish({ state: "failed", error });
  });
  return made;
}

async function make(): Promise<LocalEngine> {
  const [double] = registry().languageModels.values();
  if (double) return double;
  if (!doesBrowserSupportWebLLM()) throw unavailable("This browser cannot run a model in the page: it has no WebGPU", "webgpu");
  const config = settings?.baseURL === undefined ? prebuiltAppConfig : await appConfig(settings.baseURL);
  const id = settings?.model ?? config.model_list[0]!.model_id;
  if (!config.model_list.some((record) => record.model_id === id)) throw unavailable(`This page serves no model ${id}`, "unserved");
  const provider = webLLM(id, {
    appConfig: config,
    worker: settings?.worker,
    initProgressCallback: (progress: WebLLMProgress) => publish({ state: "loading", progress: progress.progress, text: progress.text }),
  });
  return {
    // A model that thinks out loud (Qwen3) does it between <think> tags.
    model: wrapLanguageModel({ model: provider, middleware: extractReasoningMiddleware({ tagName: "think" }) }),
    load: async () => void (await provider.createSessionWithProgress()),
  };
}

let load: ModelLoad = { state: "idle" };
const watchers = new Set<() => void>();
function publish(next: ModelLoad) {
  load = next;
  for (const listener of watchers) listener();
}

/** Where the page's model stands. The same value until it changes, so `useSyncExternalStore` can hold it. */
export function localModelLoad(): ModelLoad {
  return load;
}

/** Calls `listener` each time {@link localModelLoad} changes, and answers the unsubscribe. */
export function watchLocalModel(listener: () => void): () => void {
  watchers.add(listener);
  return () => void watchers.delete(listener);
}

/** Downloads and loads the page's model now, before anything asks it: what a screen calls when it opens. */
export async function loadLocalModel(): Promise<void> {
  if (load.state === "ready") return;
  if (load.state !== "loading") publish({ state: "loading", progress: 0, text: "" });
  // Asks the browser to keep the weights rather than evict them under pressure; a refusal changes only the odds.
  void globalThis.navigator?.storage?.persist?.().catch(() => false);
  try {
    await (await resolve()).load();
    publish({ state: "ready" });
  } catch (error) {
    publish({ state: "failed", error });
    throw error;
  }
}

/**
 * **The page's model, as a `LanguageModel`**: every call waits for the load, then goes to the
 * provider as it was asked. A page that cannot run it fails every call as `llm/unavailable`.
 */
export function localModel(): LanguageModel {
  const ready = async () => {
    await loadLocalModel();
    return (await resolve()).model as Extract<LanguageModel, { specificationVersion: "v4" }>;
  };
  return {
    specificationVersion: "v4",
    provider: "kanzo-local",
    modelId: "local",
    supportedUrls: {},
    doGenerate: async (options) => (await ready()).doGenerate(options),
    doStream: async (options) => (await ready()).doStream(options),
  };
}

/** The worker's whole script: `import { serveLocalModel } from "@kanzo-tech/ai/local"; serveLocalModel();`. */
export function serveLocalModel(): void {
  const handler = new WebWorkerMLCEngineHandler();
  self.onmessage = (message: MessageEvent) => handler.onmessage(message);
}
