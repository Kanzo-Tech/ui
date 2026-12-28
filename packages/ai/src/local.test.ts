import { Output, generateText, jsonSchema } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

const supported = vi.fn(() => true);
const made: { id: string; settings: Record<string, unknown> }[] = [];
const calls: Record<string, unknown>[] = [];
const loaded: string[] = [];
const persist = vi.fn(async () => true);
vi.stubGlobal("navigator", { storage: { persist } });

vi.mock("@browser-ai/web-llm", () => ({
  doesBrowserSupportWebLLM: () => supported(),
  WebWorkerMLCEngineHandler: class {},
  webLLM: (id: string, settings: { initProgressCallback?: (p: { progress: number; text: string }) => void }) => {
    made.push({ id, settings: settings as Record<string, unknown> });
    return {
      specificationVersion: "v4",
      provider: "web-llm",
      modelId: id,
      supportedUrls: {},
      doGenerate: async (options: Record<string, unknown>) => {
        calls.push(options);
        const json = (options.responseFormat as { type?: string } | undefined)?.type === "json";
        return {
          content: [{ type: "text", text: json ? '{"count": 42}' : "<think>counting</think>42" }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
          warnings: [],
        };
      },
      doStream: async () => {
        throw new Error("not streamed here");
      },
      createSessionWithProgress: async () => {
        settings.initProgressCallback?.({ progress: 0.5, text: "Fetching param cache[1/2]" });
        loaded.push(id);
      },
    };
  },
}));

const LISTING = {
  model_list: [
    { model: "Qwen3-4B-q4f16_1-MLC/resolve/abc/", model_id: "Qwen3-4B-q4f16_1-MLC", model_lib: "lib/Qwen3-4B-webgpu.wasm" },
    { model: "Qwen3-1.7B-q4f16_1-MLC/resolve/abc/", model_id: "Qwen3-1.7B-q4f16_1-MLC", model_lib: "lib/Qwen3-1.7B-webgpu.wasm" },
  ],
};

/** A fresh module each test: the engine and the load are the page's, made once. */
async function fresh(listing: unknown = LISTING, status = 200) {
  vi.resetModules();
  made.length = calls.length = loaded.length = 0;
  delete (globalThis as { [key: symbol]: unknown })[Symbol.for("@kanzo-tech/ai/local")];
  vi.stubGlobal("location", { href: "https://keasy.example/graphs/1" });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(listing), { status })));
  return import("./local.js");
}

beforeEach(() => supported.mockReturnValue(true));

describe("localModel", () => {
  it("asks WebLLM's provider for the first model the host lists, with every URL read against where it is served", async () => {
    const local = await fresh();
    local.configureLocalModel({ baseURL: "/models" });
    const { text, reasoningText } = await generateText({ model: local.localModel(), prompt: "How many?" });
    expect(made.map((m) => m.id)).toEqual(["Qwen3-4B-q4f16_1-MLC"]);
    const config = made[0]!.settings.appConfig as typeof LISTING;
    expect(config.model_list[0]).toMatchObject({
      model: "https://keasy.example/models/Qwen3-4B-q4f16_1-MLC/resolve/abc/",
      model_lib: "https://keasy.example/models/lib/Qwen3-4B-webgpu.wasm",
    });
    expect([text, reasoningText]).toEqual(["42", "counting"]);
  });

  it("hands the provider the JSON Schema as it is, with no grammar of its own", async () => {
    const local = await fresh();
    local.configureLocalModel({ baseURL: "/models" });
    const schema = jsonSchema<{ count: number }>({ type: "object", properties: { count: { type: "integer" } }, required: ["count"] });
    const { output } = await generateText({ model: local.localModel(), prompt: "How many?", output: Output.object({ schema }) });
    expect(output).toEqual({ count: 42 });
    expect(calls[0]!.responseFormat).toMatchObject({ type: "json", schema: { type: "object" } });
    expect(calls[0]!.providerOptions).toBeUndefined();
  });

  it("is unavailable without WebGPU before anything is fetched, and unserved when the listing is missing or empty", async () => {
    supported.mockReturnValue(false);
    let local = await fresh();
    local.configureLocalModel({ baseURL: "/models" });
    await expect(generateText({ model: local.localModel(), prompt: "x", maxRetries: 0 })).rejects.toMatchObject({ code: "llm/unavailable", data: { reason: "webgpu" } });
    expect(fetch).not.toHaveBeenCalled();
    supported.mockReturnValue(true);
    local = await fresh({}, 404);
    local.configureLocalModel({ baseURL: "/models" });
    await expect(local.loadLocalModel()).rejects.toMatchObject({ code: "llm/unavailable", data: { reason: "unserved" } });
    local = await fresh({ model_list: [] });
    local.configureLocalModel({ baseURL: "/models" });
    await expect(local.loadLocalModel()).rejects.toMatchObject({ code: "llm/unavailable", data: { reason: "unserved" } });
    expect(local.localModelLoad().state).toBe("failed");
  });

  it("loads ahead of the first call, reports the load in WebLLM's words to whoever watches it, and asks once for the storage to persist", async () => {
    const local = await fresh();
    const worker = {} as Worker;
    local.configureLocalModel({ baseURL: "/models", worker });
    const seen: string[] = [];
    local.watchLocalModel(() => seen.push(JSON.stringify(local.localModelLoad())));
    await local.loadLocalModel();
    expect(made[0]!.settings.worker).toBe(worker);
    expect(seen).toEqual([
      JSON.stringify({ state: "loading", progress: 0, text: "" }),
      JSON.stringify({ state: "loading", progress: 0.5, text: "Fetching param cache[1/2]" }),
      JSON.stringify({ state: "ready" }),
    ]);
    await generateText({ model: local.localModel(), prompt: "x" });
    expect(loaded).toEqual(["Qwen3-4B-q4f16_1-MLC"]);
    expect(persist).toHaveBeenCalled();
  });

  it("answers from the model registered in the page's registry, and never reaches WebLLM", async () => {
    const local = await fresh();
    const answer = { content: [{ type: "text", text: "scripted" }], finishReason: { unified: "stop", raw: "stop" }, usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } }, warnings: [] };
    (globalThis as { [key: symbol]: unknown })[Symbol.for("@kanzo-tech/ai/local")] = {
      languageModels: new Map([["double", { model: { specificationVersion: "v4", provider: "double", modelId: "double", supportedUrls: {}, doGenerate: async () => answer }, load: async () => {} }]]),
    };
    const { text } = await generateText({ model: local.localModel(), prompt: "x" });
    expect(text).toBe("scripted");
    expect(made).toEqual([]);
  });
});
