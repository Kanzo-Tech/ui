/**
 * **The one model double**, as data and as the answering of it: `scripted` answers a `ModelScript` as
 * the AI SDK's `LanguageModelV4` spec answers a call, for a unit test's model, and {@link chatCompletions}
 * answers the same script as an OpenAI-compatible endpoint answers an HTTP request, for a page whose
 * model is reached over the network. The page's code never learns a test is running: it asks the
 * address it always asks, and the environment answers there.
 */

/**
 * **What a model double answers**, as data: it crosses into the page as `addInitScript`'s argument,
 * and a function does not. Each call is answered by the first turn whose `when` its prompt contains
 * (a turn with none matches every call); a turn that is `once` answers one call and gives way.
 * A call no turn matches fails, naming its prompt.
 */
export interface ModelScript {
  readonly turns: readonly ModelTurn[];
  /**
   * How fast it answers, read when each call begins: `wait` ms before the first word, then `perWord`
   * ms a word — a stream a word at a time, a whole answer after the lot. Left out, it answers at once.
   */
  readonly pace?: { wait?: number; perWord?: number };
}

export interface ModelTurn {
  /** Answers a call whose prompt — every message, flattened — contains this. */
  readonly when?: string;
  /** Answers one call, then gives way to the next turn that matches. */
  readonly once?: boolean;
  readonly reply: ModelReply;
}

/** What one call answers. */
export type ModelReply =
  /** Text, with the thinking before it when there is some. */
  | { text: string; reasoning?: string }
  /** A structured answer — `Output.object`'s object, or `Output.array`'s `{ elements }` — as its JSON. */
  | { object: unknown }
  /** A call to a tool, for an agent. */
  | { tool: string; input: unknown; reasoning?: string }
  /** The call fails with these words — a stream after writing `after` first. */
  | { fail: string; after?: string }
  /** The call never answers, until it is stopped. */
  | { hang: true };

/**
 * What a model call carries that the double reads: its messages, and the signal that stops it. The
 * AI SDK's call options (`LanguageModelV4CallOptions`) are one, declared here by shape because this
 * package imports nothing of the AI SDK's.
 */
export interface PromptedCall {
  readonly prompt: readonly { readonly role: string; readonly content: string | readonly object[] }[];
  readonly abortSignal?: AbortSignal;
}

/** Everything a call was told — system, user, assistant and tool messages — flattened to text: what a turn's `when` is matched against. */
export function promptOf(call: PromptedCall): string {
  return call.prompt
    .flatMap((m) => (typeof m.content === "string" ? [m.content] : m.content.map((p) => ("text" in p ? String(p.text) : ""))))
    .join("\n");
}

/** What {@link scripted} answers with: the two calls of an AI SDK `LanguageModelV4`, by its spec's shape. */
export interface ScriptedCalls<Call extends PromptedCall = PromptedCall> {
  doGenerate(call: Call): Promise<{ content: object[]; finishReason: object; usage: object; warnings: [] }>;
  doStream(call: Call): Promise<{ stream: ReadableStream<object> }>;
}

/**
 * **The one model double's answering**: each call answered from `script` as the AI SDK's
 * `LanguageModelV4` spec answers one — a whole answer, or a stream a word at a time with its thinking
 * first. In a unit test `turns` may be a function of the call and its index among the calls of its
 * kind. `@kanzo-tech/ai/testing`'s `scriptedModel` is the SDK's `MockLanguageModelV4` over it, and
 * {@link chatCompletions} serves it over HTTP. `pace` is read when each call begins, so a page may
 * change it between calls.
 */
export function scripted<Call extends PromptedCall>(
  script: ModelScript | (Omit<ModelScript, "turns"> & { readonly turns: (call: Call, index: number) => ModelReply }),
): ScriptedCalls<Call> {
  const USAGE = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  };
  const abort = (signal: AbortSignal | undefined) => signal?.reason ?? new DOMException("Stopped", "AbortError");
  /** Settles when `signal` aborts, by rejecting with its reason: a call that never answers. */
  const stopped = (signal: AbortSignal | undefined) =>
    new Promise<never>((_, reject) => {
      if (signal?.aborted) return reject(abort(signal));
      signal?.addEventListener("abort", () => reject(abort(signal)), { once: true });
    });
  const sleep = (ms: number, signal: AbortSignal | undefined) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(abort(signal));
      if (ms <= 0) return resolve();
      const timer = setTimeout(resolve, ms);
      signal?.addEventListener("abort", () => (clearTimeout(timer), reject(abort(signal))), { once: true });
    });
  const words = (text: string) => text.match(/\S+\s*|\s+/g) ?? [];
  const written = (reply: { text: string; reasoning?: string } | { object: unknown }) =>
    "object" in reply ? { text: JSON.stringify(reply.object), reasoning: undefined } : reply;
  const pace = () => script.pace;
  // A script as the function it amounts to: the first unspent turn whose `when` the prompt contains.
  const turns = script.turns;
  const spent = new Set<ModelTurn>();
  const answer =
    typeof turns === "function"
      ? turns
      : (call: Call): ModelReply => {
          const prompt = promptOf(call);
          const turn = turns.find((t) => !spent.has(t) && (t.when === undefined || prompt.includes(t.when)));
          if (!turn) return { fail: `The model double has no turn for: ${prompt.slice(0, 120)}` };
          if (turn.once) spent.add(turn);
          return turn.reply;
        };
  let generated = 0;
  let streamed = 0;
  return {
    async doGenerate(call) {
      const reply = answer(call, generated++);
      if ("hang" in reply) return stopped(call.abortSignal);
      if ("fail" in reply) throw new Error(reply.fail);
      if ("tool" in reply) throw new Error("A whole answer calls no tool: script the agent's call to a stream.");
      const { text, reasoning } = written(reply);
      await sleep((pace()?.wait ?? 0) + words(text).length * (pace()?.perWord ?? 0), call.abortSignal);
      return {
        content: [...(reasoning ? [{ type: "reasoning", text: reasoning }] : []), { type: "text", text }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: USAGE,
        warnings: [],
      };
    },
    async doStream(call) {
      const index = streamed++;
      const reply = answer(call, index);
      const signal = call.abortSignal;
      return {
        stream: new ReadableStream<object>({
          async start(controller) {
            controller.enqueue({ type: "stream-start", warnings: [] });
            if ("hang" in reply) {
              stopped(signal).catch((reason: unknown) => controller.error(reason));
              return;
            }
            try {
              await sleep(pace()?.wait ?? 0, signal);
              const reasoning = "reasoning" in reply ? reply.reasoning : undefined;
              if (reasoning) {
                controller.enqueue({ type: "reasoning-start", id: "r" });
                for (const delta of words(reasoning)) {
                  await sleep(pace()?.perWord ?? 0, signal);
                  controller.enqueue({ type: "reasoning-delta", id: "r", delta });
                }
                controller.enqueue({ type: "reasoning-end", id: "r" });
              }
              if ("tool" in reply) {
                controller.enqueue({ type: "tool-call", toolCallId: `call-${index}`, toolName: reply.tool, input: JSON.stringify(reply.input) });
                controller.enqueue({ type: "finish", finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage: USAGE });
                controller.close();
                return;
              }
              const text = "fail" in reply ? (reply.after ?? "") : written(reply).text;
              controller.enqueue({ type: "text-start", id: "t" });
              for (const delta of words(text)) {
                await sleep(pace()?.perWord ?? 0, signal);
                controller.enqueue({ type: "text-delta", id: "t", delta });
              }
              if ("fail" in reply) {
                controller.enqueue({ type: "error", error: new Error(reply.fail) });
              } else {
                controller.enqueue({ type: "text-end", id: "t" });
                controller.enqueue({ type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage: USAGE });
              }
              controller.close();
            } catch (reason) {
              controller.error(reason);
            }
          },
        }),
      };
    },
  };
}

/** What an OpenAI-compatible endpoint is sent, as far as the double reads it. */
interface ChatCompletionsRequest {
  readonly stream?: boolean;
  readonly model?: string;
  readonly messages: readonly {
    readonly role: string;
    readonly content?: string | readonly { readonly type: string; readonly text?: string }[] | null;
  }[];
}

/** An HTTP answer, as Playwright's `route.fulfill` takes one. */
export interface ChatCompletionsAnswer {
  readonly status: number;
  readonly contentType: string;
  readonly body: string;
}

/**
 * **A script served as an OpenAI-compatible model** — `POST {base}/chat/completions`, the API every
 * provider of the kind speaks (Ollama, LM Studio, vLLM, a gateway, a host's own relay): a request is
 * answered from `script` through {@link scripted}, streamed as server-sent `chat.completion.chunk`s
 * when it asks for a stream and as one `chat.completion` when not. Thinking goes out as
 * `reasoning_content`, the field the AI SDK's OpenAI-compatible provider reads; a tool call as
 * `tool_calls`; a failure as the provider's own error body, a 500 before anything is written and an
 * error chunk after. `{ hang: true }` never settles, as a provider that accepts and never answers.
 *
 * `prompts` collects each call's prompt, flattened as {@link promptOf} flattens it — tool results
 * included, since a request carries them as messages of their own.
 */
export function chatCompletions(script: ModelScript, prompts: string[] = []): (request: ChatCompletionsRequest) => Promise<ChatCompletionsAnswer> {
  const calls = scripted(script);
  return async (request) => {
    const call: PromptedCall = {
      prompt: request.messages.map((m) => ({
        role: m.role,
        content: typeof m.content === "string" ? m.content : (m.content ?? []).map((part) => ({ text: part.text ?? "" })),
      })),
    };
    prompts.push(promptOf(call));
    const base = { id: "chatcmpl-double", created: 0, model: request.model ?? "double" };
    const failed = (message: string): ChatCompletionsAnswer => ({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ error: { message, type: "server_error" } }),
    });
    if (!request.stream) {
      try {
        const { content } = await calls.doGenerate(call);
        const part = (type: string) => (content as { type: string; text: string }[]).find((p) => p.type === type)?.text;
        const message = { role: "assistant", content: part("text") ?? "", ...(part("reasoning") ? { reasoning_content: part("reasoning") } : {}) };
        return {
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ...base, object: "chat.completion", choices: [{ index: 0, message, finish_reason: "stop" }] }),
        };
      } catch (reason) {
        return failed(reason instanceof Error ? reason.message : String(reason));
      }
    }
    const chunk = (delta: object, finish: string | null = null) =>
      `data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
    const events: string[] = [];
    const { stream } = await calls.doStream(call);
    const reader = stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const part = value as { type: string; delta?: string; toolCallId?: string; toolName?: string; input?: string; error?: Error; finishReason?: { raw: string } };
      if (part.type === "reasoning-delta") events.push(chunk({ role: "assistant", reasoning_content: part.delta }));
      if (part.type === "text-delta") events.push(chunk({ role: "assistant", content: part.delta }));
      if (part.type === "tool-call")
        events.push(chunk({ role: "assistant", tool_calls: [{ index: 0, id: part.toolCallId, type: "function", function: { name: part.toolName, arguments: part.input } }] }));
      if (part.type === "finish") events.push(chunk({}, part.finishReason?.raw ?? "stop"));
      if (part.type === "error") {
        if (events.length === 0) return failed(part.error?.message ?? "failed");
        events.push(`data: ${JSON.stringify({ error: { message: part.error?.message ?? "failed", type: "server_error" } })}\n\n`);
      }
    }
    events.push("data: [DONE]\n\n");
    return { status: 200, contentType: "text/event-stream", body: events.join("") };
  };
}
