import { Output, generateText, jsonSchema, streamText } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

const supported = vi.fn(() => true);
const requests: Record<string, unknown>[] = [];
const made: { id: string; settings: Record<string, unknown> }[] = [];
const loaded: string[] = [];
/** A load that waits for its test to let it finish, by model id. */
const gates = new Map<string, Promise<void>>();
const persist = vi.fn(async () => true);
vi.stubGlobal("navigator", { storage: { persist } });
/** What the fake engine does with a request, when a test takes it over; and how often it was interrupted. */
type Created = { choices: { message: { content: string | null }; finish_reason: string | null }[]; usage?: { prompt_tokens: number; completion_tokens: number } };
let creating: ((request: Record<string, unknown>) => Promise<Created>) | undefined;
let interrupt = () => {};
const interrupts: number[] = [];
/** What the wrapped provider's own doGenerate and doStream answer, when a test takes them over. */
let generating: (() => Record<string, unknown>) | undefined;
let streaming: (() => ReadableStream) | undefined;

vi.mock("@browser-ai/web-llm", () => ({
  doesBrowserSupportWebLLM: () => supported(),
  webLLM: (id: string, settings: Record<string, unknown>) => {
    made.push({ id, settings });
    return {
      specificationVersion: "v4",
      provider: "web-llm",
      modelId: id,
      supportedUrls: {},
      doGenerate: async () => generating?.() ?? ({
        content: [{ type: "text", text: "<think>counting</think>42" }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      }),
      doStream: async () => {
        if (!streaming) throw new Error("not streamed here");
        return { stream: streaming() };
      },
      createSessionWithProgress: async () => {
        await gates.get(id);
        loaded.push(id);
      },
      // The engine the provider keeps private, which a grammar is handed to directly.
      getEngine: async () => ({
        chat: {
          completions: {
            create: async (request: Record<string, unknown>) => {
              requests.push(request);
              if (creating) return creating(request);
              return { choices: [{ message: { content: "People : Person from User" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 5 } };
            },
          },
        },
        interruptGenerate: async () => (interrupts.push(requests.length), interrupt()),
      }),
    };
  },
}));

// WebLLM's own list, in the shape it ships: Hugging Face URLs, and what it knows of each model.
const PREBUILT = [
  "Qwen3-4B-q4f16_1-MLC",
  "Llama-3.2-3B-Instruct-q4f16_1-MLC",
  "Hermes-3-Llama-3.2-3B-q4f16_1-MLC",
  "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
  "Qwen3-1.7B-q4f16_1-MLC",
  "SmolLM2-1.7B-Instruct-q4f16_1-MLC",
  "Phi-3.5-mini-instruct-q4f16_1-MLC",
  "gemma-2-2b-it-q4f16_1-MLC",
  "TinyLlama-1.1B-Chat-v1.0-q4f16_1-MLC",
];
vi.mock("@mlc-ai/web-llm", () => ({
  prebuiltAppConfig: {
    model_list: PREBUILT.map((id) => ({ model: `https://huggingface.co/mlc-ai/${id}`, model_id: id, model_lib: `https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/${id}-webgpu.wasm` })),
  },
}));

const served = new Map<string, unknown>();
const fetched: string[] = [];
vi.stubGlobal("location", { href: "https://keasy.example/ask" });
vi.stubGlobal("fetch", async (url: URL) => {
  fetched.push(url.href);
  const body = served.get(url.href);
  return body === undefined ? new Response("Not Found", { status: 404 }) : Response.json(body);
});

const { loadLocalModel, localModel, localModelLoad, localProvider, setLocalProvider, watchLocalModel } = await import("./local");
const { dom } = await import("@kanzo-tech/testing/dom");

const REGISTRY = Symbol.for("@kanzo-tech/llm/local");
const scope = globalThis as { [key: symbol]: unknown };

beforeEach(() => {
  supported.mockReturnValue(true);
  creating = generating = streaming = undefined;
  interrupt = () => {};
  interrupts.length = 0;
  delete scope[REGISTRY];
});

describe("localModel", () => {
  it("holds the model to a grammar a call passes, on the engine itself", async () => {
    const grammar = 'root ::= "People : Person from User"';
    const { text } = await generateText({
      model: localModel("Qwen3-4B-q4f16_1-MLC"),
      system: "Write the mapping.",
      prompt: "User",
      providerOptions: { kanzo: { grammar } },
    });
    expect(text).toBe("People : Person from User");
    expect(requests.at(-1)).toMatchObject({
      response_format: { type: "grammar", grammar },
      messages: [
        { role: "system", content: "Write the mapping." },
        { role: "user", content: "User" },
      ],
    });
  });

  it("answers through WebLLM, with what the model thought kept apart from what it said", async () => {
    const { text, reasoningText } = await generateText({ model: localModel("Qwen3-4B-q4f16_1-MLC"), prompt: "?" });
    expect(text).toBe("42");
    expect(reasoningText).toBe("counting");
  });

  it("makes one engine per model per page", async () => {
    const before = made.length;
    const a = localModel("Llama-3.2-3B-Instruct-q4f16_1-MLC");
    expect(localModel("Llama-3.2-3B-Instruct-q4f16_1-MLC")).toBe(a);
    await generateText({ model: a, prompt: "?" });
    await generateText({ model: localModel("Llama-3.2-3B-Instruct-q4f16_1-MLC"), prompt: "?" });
    expect(made.length).toBe(before + 1);
  });

  it("hands WebLLM the worker, and reports the load in WebLLM's words to whoever watches it", async () => {
    const worker = new EventTarget() as Worker;
    setLocalProvider(localProvider({ worker }));
    const id = "Hermes-3-Llama-3.2-3B-q4f16_1-MLC";
    const seen: unknown[] = [];
    const unwatch = watchLocalModel(id, () => seen.push(localModelLoad(id)));
    expect(localModelLoad(id)).toEqual({ state: "idle" });
    let finish = () => {};
    gates.set(id, new Promise<void>((resolve) => (finish = resolve)));
    const loading = loadLocalModel(id);
    await vi.waitFor(() => expect(made.at(-1)?.id).toBe(id));
    const { settings } = made.at(-1)!;
    expect(settings.worker).toBe(worker);
    (settings.initProgressCallback as (r: { progress: number; text: string; timeElapsed: number }) => void)({
      progress: 0.5,
      text: "Fetching param cache[3/10]",
      timeElapsed: 1,
    });
    expect(localModelLoad(id)).toEqual({ state: "loading", progress: 0.5, text: "Fetching param cache[3/10]" });
    // The same value until it changes: a snapshot `useSyncExternalStore` can hold.
    expect(localModelLoad(id)).toBe(localModelLoad(id));
    finish();
    await loading;
    expect(localModelLoad(id)).toEqual({ state: "ready" });
    unwatch();
    expect(seen).toEqual([
      { state: "loading", progress: 0, text: "" },
      { state: "loading", progress: 0.5, text: "Fetching param cache[3/10]" },
      { state: "loading", progress: 1, text: "Warming up" },
      { state: "ready" },
    ]);
  });

  it("says what the worker said when the load fails there, not WebLLM's \"Unknown error\"", async () => {
    const worker = new EventTarget() as Worker;
    setLocalProvider(localProvider({ worker }));
    const id = "TinyLlama-1.1B-Chat-v1.0-q4f16_1-MLC";
    let fail = () => {};
    gates.set(id, new Promise<void>((_, reject) => (fail = () => reject(new Error("Failed to initialize WebLLM engine: Unknown error")))));
    const loading = loadLocalModel(id);
    await vi.waitFor(() => expect(made.at(-1)?.id).toBe(id));
    worker.dispatchEvent(new MessageEvent("message", { data: { kind: "throw", uuid: "1", content: "Error: Device was lost" } }));
    fail();
    await expect(loading).rejects.toThrow("The model did not load: Error: Device was lost");
    expect(localModelLoad(id)).toMatchObject({ state: "failed", error: { message: "The model did not load: Error: Device was lost" } });
  });

  it("reports a load that cannot happen as failed, with what stopped it", async () => {
    supported.mockReturnValue(false);
    const id = "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";
    await expect(loadLocalModel(id)).rejects.toMatchObject({ code: "llm/unavailable" });
    expect(localModelLoad(id)).toMatchObject({ state: "failed", error: { code: "llm/unavailable" } });
  });

  it("fails as llm/unavailable without WebGPU, before anything loads or is fetched", async () => {
    supported.mockReturnValue(false);
    setLocalProvider(localProvider({ baseURL: "/models" }));
    const before = fetched.length;
    const call = generateText({ model: localModel("Qwen3-1.7B-q4f16_1-MLC"), prompt: "?" });
    await expect(call).rejects.toMatchObject({ code: "llm/unavailable", data: { reason: "webgpu" } });
    expect(fetched.length).toBe(before);
  });

  it("loads ahead of the first call, on the one engine, and asks once for the storage to persist", async () => {
    const before = made.length;
    const already = loaded.length;
    const model = localModel("SmolLM2-1.7B-Instruct-q4f16_1-MLC");
    await loadLocalModel("SmolLM2-1.7B-Instruct-q4f16_1-MLC");
    await loadLocalModel("Phi-3.5-mini-instruct-q4f16_1-MLC");
    expect(loaded.slice(already)).toEqual(["SmolLM2-1.7B-Instruct-q4f16_1-MLC", "Phi-3.5-mini-instruct-q4f16_1-MLC"]);
    expect(made.length).toBe(before + 2);
    await generateText({ model, prompt: "?" });
    expect(made.length).toBe(before + 2);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("refuses to load without WebGPU, as a call does", async () => {
    supported.mockReturnValue(false);
    await expect(loadLocalModel("gemma-2-2b-it-q4f16_1-MLC")).rejects.toMatchObject({ code: "llm/unavailable" });
  });
});

describe("localModel, honest about how a generation ended", () => {
  const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  };
  const finished = (text: string, raw: string, unified = "stop") => () => ({ content: [{ type: "text", text }], finishReason: { unified, raw }, usage, warnings: [] });
  const model = () => localModel("Qwen3-4B-q4f16_1-MLC");

  it("rejects as llm/truncated a structured answer the context cut off, not as JSON that does not parse", async () => {
    creating = async () => ({ choices: [{ message: { content: '{\n  "x": 1,\n  "y": ' }, finish_reason: "length" }] });
    const call = generateText({ model: model(), prompt: "?", output: Output.object({ schema: jsonSchema<{ x: number; y: number }>({ type: "object", properties: { x: { type: "number" }, y: { type: "number" } }, required: ["x", "y"] }) }), maxRetries: 0 });
    await expect(call).rejects.toMatchObject({ code: "llm/truncated" });
  });

  it("asks for JSON as the one layout JSON.stringify writes, never as WebLLM's json_object", async () => {
    creating = async () => ({ choices: [{ message: { content: '{\n  "x": 1\n}' }, finish_reason: "stop" }] });
    const schema = jsonSchema<{ x: number }>({ type: "object", properties: { x: { type: "number" } }, required: ["x"], additionalProperties: false });
    const { output } = await generateText({ model: model(), prompt: "?", output: Output.object({ schema }), maxRetries: 0 });
    expect(output).toEqual({ x: 1 });
    const format = requests.at(-1)!.response_format as { type: string; grammar: string };
    expect(format.type).toBe("grammar");
    expect(format.grammar).toContain('"\\n  " "\\"x\\"" ": "');
  });

  it("rejects as llm/truncated a grammar-held answer the context cut off", async () => {
    creating = async () => ({ choices: [{ message: { content: "People : Pers" }, finish_reason: "length" }] });
    await expect(generateText({ model: model(), prompt: "?", providerOptions: { kanzo: { grammar: "root ::= x" } } })).rejects.toMatchObject({ code: "llm/truncated" });
  });

  it("returns text the context cut off with the finish length, not stop", async () => {
    generating = finished("Once upon a", "length");
    const { text, finishReason } = await generateText({ model: model(), prompt: "?" });
    expect(text).toBe("Once upon a");
    expect(finishReason).toBe("length");
  });

  it("rejects an interrupted generation as an AbortError, with the text it had written never returned", async () => {
    generating = finished('{"x": 1', "abort", "other");
    await expect(generateText({ model: model(), prompt: "?", maxRetries: 0 })).rejects.toMatchObject({ name: "AbortError" });
    creating = async () => ({ choices: [{ message: { content: "People" }, finish_reason: "abort" }] });
    await expect(generateText({ model: model(), prompt: "?", maxRetries: 0, providerOptions: { kanzo: { grammar: "root ::= x" } } })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("ends an interrupted stream as an AbortError", async () => {
    streaming = () =>
      new ReadableStream({
        start(controller) {
          controller.enqueue({ type: "stream-start", warnings: [] });
          controller.enqueue({ type: "text-start", id: "t" });
          controller.enqueue({ type: "text-delta", id: "t", delta: "{" });
          controller.enqueue({ type: "text-end", id: "t" });
          controller.enqueue({ type: "finish", finishReason: { unified: "other", raw: "abort" }, usage });
          controller.close();
        },
      });
    const result = streamText({ model: model(), prompt: "?", maxRetries: 0 });
    await expect(
      (async () => {
        for await (const _ of result.textStream) void _;
      })(),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("localModel, one call at a time and each call's interrupt its own", () => {
  const grammar = { kanzo: { grammar: "root ::= x" } };
  /** A fake engine whose requests wait for the test; an interrupt finishes the running one as `abort`. */
  function slow() {
    const running: { request: Record<string, unknown>; finish: (reason: string) => void }[] = [];
    creating = (request) =>
      new Promise((resolve) => {
        running.push({ request, finish: (reason) => resolve({ choices: [{ message: { content: reason === "abort" ? "{" : "done" }, finish_reason: reason }] }) });
      });
    interrupt = () => running.at(-1)?.finish("abort");
    return running;
  }
  const model = () => localModel("Qwen3-4B-q4f16_1-MLC");

  it("drops a call aborted while it waits, without the engine hearing of it, and the running call finishes", async () => {
    const running = slow();
    const first = generateText({ model: model(), prompt: "first", providerOptions: grammar, maxRetries: 0 });
    await vi.waitFor(() => expect(running).toHaveLength(1));
    const stop = new AbortController();
    const second = generateText({ model: model(), prompt: "second", providerOptions: grammar, abortSignal: stop.signal, maxRetries: 0 });
    const third = generateText({ model: model(), prompt: "third", providerOptions: grammar, maxRetries: 0 });
    await new Promise((r) => setTimeout(r, 10));
    expect(running).toHaveLength(1);
    stop.abort();
    await expect(second).rejects.toMatchObject({ name: "AbortError" });
    expect(interrupts).toEqual([]);
    running[0]!.finish("stop");
    expect((await first).text).toBe("done");
    // The one dropped never reached the engine; the one behind it did, in its turn.
    await vi.waitFor(() => expect(running).toHaveLength(2));
    expect(JSON.stringify(running[1]!.request)).toContain("third");
    running[1]!.finish("stop");
    expect((await third).text).toBe("done");
    expect(interrupts).toEqual([]);
  });

  it("interrupts the running call when its own signal aborts, and the caller sees an abort, not text", async () => {
    const running = slow();
    const stop = new AbortController();
    const first = generateText({ model: model(), prompt: "first", providerOptions: grammar, abortSignal: stop.signal, maxRetries: 0 });
    await vi.waitFor(() => expect(running).toHaveLength(1));
    stop.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(interrupts).toHaveLength(1);
  });
});

describe("loadLocalModel, warmed up", () => {
  const id = "Qwen3-1.7B-q4f16_1-MLC";

  it("is ready only after one tiny structured generation, through the engine's turn", async () => {
    let finish = () => {};
    creating = (request) =>
      request.max_tokens === undefined
        ? Promise.resolve({ choices: [{ message: { content: "x" }, finish_reason: "stop" }] })
        : new Promise((resolve) => (finish = () => resolve({ choices: [{ message: { content: "{}" }, finish_reason: "length" }] })));
    const before = requests.length;
    const loading = loadLocalModel(id);
    await vi.waitFor(() => expect(requests.at(-1)).toMatchObject({ response_format: { type: "json_object" }, max_tokens: 2 }));
    expect(localModelLoad(id)).toMatchObject({ state: "loading", progress: 1, text: "Warming up" });
    // A call made now waits behind the warm-up.
    const asked = generateText({ model: localModel(id), prompt: "?", providerOptions: { kanzo: { grammar: "root ::= x" } } });
    await new Promise((r) => setTimeout(r, 10));
    expect(requests.length).toBe(before + 1);
    finish();
    await loading;
    expect(localModelLoad(id)).toEqual({ state: "ready" });
    expect((await asked).text).toBe("x");
  });

  it("marks the load, the warm-up and the first call in the performance timeline, once each", async () => {
    const measure = vi.spyOn(performance, "measure");
    const other = "Hermes-3-Llama-3.2-3B-q4f16_1-MLC";
    await loadLocalModel(other);
    await generateText({ model: localModel(other), prompt: "?" });
    await generateText({ model: localModel(other), prompt: "?" });
    expect(measure.mock.calls.map(([name]) => name)).toEqual(["kanzo:llm:load", "kanzo:llm:warm-up", "kanzo:llm:first-call"]);
    measure.mockRestore();
  });

  it("loads all the same when the warm-up fails", async () => {
    const other = "Llama-3.2-3B-Instruct-q4f16_1-MLC";
    creating = async () => {
      throw new Error("warm-up failed");
    };
    await loadLocalModel(other);
    expect(localModelLoad(other)).toEqual({ state: "ready" });
  });
});

describe("localProvider, served from the host's own origin", () => {
  it("is unserved when the listing is missing, lists nothing, or does not list the id asked", async () => {
    setLocalProvider(localProvider({ baseURL: "/nothing" }));
    await expect(loadLocalModel()).rejects.toMatchObject({ code: "llm/unavailable", data: { reason: "unserved" } });
    expect(localModelLoad()).toMatchObject({ state: "failed", error: { data: { reason: "unserved" } } });
    served.set("https://keasy.example/empty/app-config.json", { model_list: [] });
    setLocalProvider(localProvider({ baseURL: "/empty/" }));
    await expect(generateText({ model: localModel("nothing-at-all"), prompt: "?" })).rejects.toMatchObject({ data: { reason: "unserved" } });
    served.set("https://keasy.example/one/app-config.json", { model_list: [{ model: "a/", model_id: "served-a", model_lib: "a.wasm" }] });
    setLocalProvider(localProvider({ baseURL: "/one" }));
    await expect(loadLocalModel("not-served")).rejects.toMatchObject({ data: { reason: "unserved" } });
  });

  it("serves every model its app-config.json lists, in order, the first when no id is asked, with WebLLM's config handed on as written", async () => {
    served.set("https://keasy.example/served/app-config.json", {
      model_list: [
        { model: "Qwen3-4B-MLC/resolve/a5c9fab/", model_id: "served-qwen3-4b", model_lib: "lib/v0_2_86/Qwen3-4B.wasm", overrides: { context_window_size: 4096 } },
        { model: "https://keasy.example/elsewhere/gemma/", model_id: "served-gemma", model_lib: "/lib/gemma.wasm" },
      ],
      cacheBackend: "indexeddb",
    });
    const provider = localProvider({ baseURL: "/served" });
    setLocalProvider(provider);
    expect(await provider.models()).toEqual(["served-qwen3-4b", "served-gemma"]);
    const { text } = await generateText({ model: localModel(), prompt: "?" });
    expect(text).toBe("42");
    expect(made.at(-1)!.id).toBe("served-qwen3-4b");
    expect(made.at(-1)!.settings.appConfig).toEqual({
      model_list: [
        {
          model: "https://keasy.example/served/Qwen3-4B-MLC/resolve/a5c9fab/",
          model_id: "served-qwen3-4b",
          model_lib: "https://keasy.example/served/lib/v0_2_86/Qwen3-4B.wasm",
          overrides: { context_window_size: 4096 },
        },
        { model: "https://keasy.example/elsewhere/gemma/", model_id: "served-gemma", model_lib: "https://keasy.example/lib/gemma.wasm" },
      ],
      cacheBackend: "indexeddb",
    });
    // The first listed and the same id asked by name are one engine.
    const before = made.length;
    await generateText({ model: localModel("served-qwen3-4b"), prompt: "?" });
    expect(made.length).toBe(before);
    expect(localModelLoad()).toEqual({ state: "ready" });
  });
});

describe("localModel, when a test registered a provider for its id", () => {
  it("answers from the script registered for its id, records the prompt, and never reaches WebLLM", async () => {
    supported.mockReturnValue(false);
    const before = made.length;
    const env = dom({} as HTMLElement, { models: { "Qwen3-0.6B-scripted": { turns: [{ when: "How many", reply: { text: "Four." } }] } } });
    await loadLocalModel("Qwen3-0.6B-scripted");
    expect(localModelLoad("Qwen3-0.6B-scripted")).toEqual({ state: "ready" });
    const { text } = await generateText({ model: localModel("Qwen3-0.6B-scripted"), prompt: "How many laureates?" });
    expect(text).toBe("Four.");
    expect(await env.prompts("Qwen3-0.6B-scripted")).toEqual(["How many laureates?"]);
    expect(made.length).toBe(before);
  });

  it("asks the first scripted id when no id is asked, before the host's provider lists anything", async () => {
    // A fresh page: `localModel()` resolved in an earlier test, and one page resolves it once.
    vi.resetModules();
    const page = await import("./local");
    page.setLocalProvider(page.localProvider({ baseURL: "/never-fetched" }));
    const before = fetched.length;
    dom({} as HTMLElement, { models: { "first-scripted": { turns: [{ reply: { text: "First." } }] }, "second-scripted": { turns: [] } } });
    const { text } = await generateText({ model: page.localModel(), prompt: "?" });
    expect(text).toBe("First.");
    expect(page.localModelLoad()).toEqual({ state: "ready" });
    expect(fetched.length).toBe(before);
  });

  it("fails the load with the script's words, as WebLLM's does when a shard cannot be fetched", async () => {
    dom({} as HTMLElement, { models: { "Qwen3-1.7B-scripted": { turns: [], load: { fail: "Cannot fetch params_shard_0.bin" } } } });
    await expect(loadLocalModel("Qwen3-1.7B-scripted")).rejects.toThrow("Cannot fetch params_shard_0.bin");
    expect(localModelLoad("Qwen3-1.7B-scripted")).toMatchObject({ state: "failed" });
  });

  it("answers with WebLLM when nothing registered the id", async () => {
    const before = made.length;
    await generateText({ model: localModel("gemma-2-2b-it-q4f16_1-MLC"), prompt: "?" });
    expect(made.length).toBe(before + 1);
  });
});

describe("localModel, a structured call's deadline", () => {
  // Models no earlier test asked: an engine is made once a page, with the deadline of its provider.
  const serve = (id: string, deadline: number) => {
    served.set(`https://keasy.example/${id}/app-config.json`, { model_list: [{ model: "m/", model_id: id, model_lib: "m.wasm" }] });
    setLocalProvider(localProvider({ baseURL: `/${id}`, deadline }));
    return localModel(id);
  };

  it("interrupts a call still writing when its deadline passes, and rejects as llm/silent", async () => {
    const late = serve("late", 20);
    creating = () => new Promise((resolve) => (interrupt = () => resolve({ choices: [{ message: { content: "{" }, finish_reason: "abort" }] })));
    const call = generateText({ model: late, prompt: "?", providerOptions: { kanzo: { grammar: "root ::= x" } }, maxRetries: 0 });
    await expect(call).rejects.toMatchObject({ code: "llm/silent", data: { after: 20, stage: "generating" } });
    expect(interrupts).toHaveLength(1);
  });

  it("leaves a call that answers in time alone", async () => {
    const { text } = await generateText({ model: serve("timely", 1_000), prompt: "?", providerOptions: { kanzo: { grammar: "root ::= x" } }, maxRetries: 0 });
    expect(text).toBe("People : Person from User");
    expect(interrupts).toEqual([]);
  });
});
