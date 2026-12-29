import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DirectChatTransport, ToolLoopAgent, jsonSchema, tool } from "ai";
import { describe, expect, it, vi } from "vitest";
import { Chat, ChatSkeleton } from "./chat.js";
import type { Proposal } from "./task/index.js";
import { useChat } from "@ai-sdk/react";
import { scriptedModel } from "./testing.js";

/** A Task's offer of `value`, accepted, as `propose` hands one over. */
const offer = <V,>(value: V, rationale?: string): Proposal<V> => ({
  id: `offer-${JSON.stringify(value)}`,
  task: "questions",
  value,
  target: { add: "" },
  verdict: { ok: true },
  attempts: 1,
  rationale,
});

/** An agent with one tool, `query`, that the mock model calls once before it answers. */
function agent() {
  const model = scriptedModel({
    turns: [
      { once: true, reply: { tool: "query", input: { sql: "select count(*) from node" } } },
      { reply: { text: "There are **4** nodes." } },
    ],
  });
  return new ToolLoopAgent({
    model,
    tools: {
      query: tool({
        description: "Run SQL over the graph",
        inputSchema: jsonSchema<{ sql: string }>({
          type: "object",
          properties: { sql: { type: "string" } },
          required: ["sql"],
        }),
        execute: async () => ({ rows: 4 }),
      }),
    },
  });
}

function Harness(props: { draw?: boolean }) {
  const chat = useChat({ transport: new DirectChatTransport({ agent: agent() }) });
  return (
    <Chat
      chat={chat}
      empty={<p>Ask about your graph.</p>}
      proposals={[offer("How many nodes are there?", "nodes")]}
      tools={
        props.draw
          ? { query: (part) => (part.state === "output-available" ? <p>Rows: {JSON.stringify(part.output)}</p> : <p>Counting…</p>) }
          : undefined
      }
    />
  );
}

describe("Chat", () => {
  it("starts empty, with the questions to start from", () => {
    render(<Harness />);
    expect(screen.getByText("Ask about your graph.")).not.toBeNull();
    expect(screen.getByRole("button", { name: "How many nodes are there?" })).not.toBeNull();
  });

  it("asks, shows the tool call the model made, and streams the answer as markdown", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "How many nodes are there?" }));

    expect(await screen.findByText("How many nodes are there?", { selector: "p" })).not.toBeNull();
    await waitFor(() => expect(document.querySelector("[data-slot=tool]")?.getAttribute("data-state")).toBe("output-available"));
    expect(document.querySelector("[data-slot=tool-header]")?.textContent).toContain("query");
    await waitFor(() =>
      expect(document.querySelector('[data-slot=message-markdown] [data-streamdown="strong"]')?.textContent).toBe("4"),
    );
  });

  it("holds the answer's place in the transcript from the question sent until the model's first word", () => {
    const asked = { id: "u1", role: "user" as const, parts: [{ type: "text" as const, text: "How many nodes are there?" }] };
    const { rerender } = render(<Chat chat={{ ...idle, messages: [asked], status: "submitted" }} />);
    const waiting = document.querySelector("[data-slot=chat-waiting]");
    expect(waiting?.querySelector("[role=status]")?.textContent).toBe("Thinking…");

    const answering = { id: "a1", role: "assistant" as const, parts: [{ type: "text" as const, text: "There are", state: "streaming" as const }] };
    rerender(<Chat chat={{ ...idle, messages: [asked, answering], status: "streaming" }} />);
    expect(document.querySelector("[data-slot=chat-waiting]")).toBeNull();
  });

  it("lets the host draw its own tool's result", async () => {
    const user = userEvent.setup();
    render(<Harness draw />);
    await user.type(screen.getByPlaceholderText("Ask anything…"), "count{Enter}");
    // Once answered, the work is one line, and the call one step in it, each opened by the reader.
    const work = await screen.findByRole("button", { name: /Used 1 tool/ });
    if (work.getAttribute("aria-expanded") !== "true") await user.click(work);
    await user.click(await screen.findByText("query"));
    expect(await screen.findByText('Rows: {"rows":4}')).not.toBeNull();
    // The host's drawing is the whole result: the input's JSON is not drawn above it a second time.
    expect(document.querySelector("[data-slot=tool-input]")).toBeNull();
  });

  it("hands its translations to the submit button and its tool calls", async () => {
    const chat = {
      ...idle,
      status: "ready",
      messages: [{ id: "a", role: "assistant", parts: [{ type: "tool-query", toolCallId: "c", state: "input-available", input: {} }] }],
    };
    render(<Chat chat={chat as never} translations={{ send: "Enviar", stopped: "Detenida", worked: () => "Una consulta" }} />);
    expect(screen.getByRole("button", { name: "Enviar" })).not.toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: /Una consulta/ }));
    expect(document.querySelector("[data-slot=tool-badge]")?.textContent).toBe("Detenida");
  });

  it("asks the host how a returned call ended, and draws its steps without reasoning's rail", async () => {
    const chat = {
      ...idle,
      status: "ready",
      messages: [{ id: "a", role: "assistant", parts: [{ type: "tool-check", toolCallId: "c", state: "output-available", input: {}, output: { errors: ["rides is a Mount"] } }] }],
    };
    const outcome = (part: { output?: unknown }) => {
      const errors = (part.output as { errors: string[] }).errors;
      return errors.length ? { label: `${errors.length} error`, failed: true } : { label: "Checked" };
    };
    render(<Chat chat={chat as never} outcome={outcome} />);
    await userEvent.setup().click(screen.getByRole("button", { name: /Used 1 tool/ }));
    expect(document.querySelector("[data-slot=tool-badge]")?.textContent).toBe("1 error");
    expect(document.querySelector("[data-slot=tool]")?.getAttribute("data-failed")).toBe("true");
    expect(document.querySelector("[data-slot=chat-work] .border-s")).toBeNull();
  });

  it("hands the host's renderer every state, and says whether the call will ever settle", async () => {
    const calls: { state: string; stopped: boolean }[] = [];
    const query = (state: string, status: string) => ({
      ...idle,
      status,
      messages: [{ id: "a", role: "assistant", parts: [{ type: "tool-query", toolCallId: "c", state, input: { sql: "select 1" } }] }],
    });
    const tools = { query: (part: { state: string }, call: { stopped: boolean }) => (calls.push({ state: part.state, ...call }), <p>drawn</p>) };
    const { rerender } = render(<Chat chat={query("input-available", "streaming") as never} tools={tools} />);
    // The answer stopped with the call still at `input-available`: it will never settle.
    rerender(<Chat chat={query("input-available", "ready") as never} tools={tools} />);
    if (document.querySelector("[data-slot=tool]") === null) await userEvent.setup().click(screen.getByRole("button", { name: /Used 1 tool/ }));
    expect(calls.at(0)).toEqual({ state: "input-available", stopped: false });
    expect(calls.at(-1)).toEqual({ state: "input-available", stopped: true });
    expect(document.querySelector("[data-slot=tool]")?.getAttribute("data-stopped")).toBe("true");
  });

  it("folds the work into one line and draws the answer as one stretch of words, each chart where they place it", () => {
    const parts = [
      { type: "tool-query", toolCallId: "a", state: "output-available", input: { title: "Rides by station age" }, output: {} },
      { type: "text", text: "My first ratio was wrong.", state: "done" },
      { type: "tool-query", toolCallId: "b", state: "output-available", input: { title: "Electric share by age" }, output: {} },
      { type: "tool-show", toolCallId: "c", state: "output-available", input: { title: "Share by year" }, output: { ref: "chart-1" } },
      { type: "text", text: "Newer stations see more electric rides.\n\n[[chart-1]]\n\nStations from 2020 lead.", state: "done" },
    ];
    const chat = { ...idle, status: "ready", messages: [{ id: "m", role: "assistant", parts }] };
    render(
      <Chat
        answers={["show"]}
        chat={chat as never}
        label={(part) => (part.input as { title: string }).title}
        tools={{ show: () => <p>the chart</p> }}
        translations={{ worked: (calls) => `Ran ${calls.query} queries` }}
      />,
    );
    const work = screen.getByRole("button", { name: /Ran 2 queries/ });
    expect(work.getAttribute("aria-expanded")).toBe("false");
    const answer = screen.getByText("Newer stations see more electric rides.");
    const chart = screen.getByText("the chart");
    const after = screen.getByText("Stations from 2020 lead.");
    // The folded work, then the answer as it was written: words, the chart its line places, words.
    expect(work.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(answer.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(chart.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/\[\[/)).toBeNull();
    expect(screen.queryByText("My first ratio was wrong.")).toBeNull();
  });

  it("holds back a place half-written while the words stream, and draws a chart they never placed once they are done", () => {
    const parts = [
      { type: "tool-show", toolCallId: "c", state: "output-available", input: {}, output: { ref: "chart-1" } },
      { type: "text", text: "Newer stations lead.\n\n[[cha", state: "streaming" },
    ];
    const streaming = { ...idle, status: "streaming", messages: [{ id: "m", role: "assistant", parts }] };
    const { rerender } = render(<Chat answers={["show"]} chat={streaming as never} tools={{ show: () => <p>the chart</p> }} />);
    expect(screen.queryByText(/\[\[/)).toBeNull();
    expect(screen.queryByText("the chart")).toBeNull();
    const done = { ...idle, status: "ready", messages: [{ id: "m", role: "assistant", parts: [parts[0], { type: "text", text: "Newer stations lead.", state: "done" }] }] };
    rerender(<Chat answers={["show"]} chat={done as never} tools={{ show: () => <p>the chart</p> }} />);
    expect(screen.getByText("the chart")).not.toBeNull();
  });

  it("keeps a chart shown before the work's last step folded with the work, so the answer does not arrive chart by chart", async () => {
    const parts = [
      { type: "tool-show", toolCallId: "a", state: "output-available", input: { title: "A first draft" }, output: {} },
      { type: "tool-query", toolCallId: "b", state: "input-available", input: { title: "Electric share by age" } },
    ];
    const chat = { ...idle, status: "streaming", messages: [{ id: "m", role: "assistant", parts }] };
    const { container } = render(
      <Chat
        answers={["show"]}
        chat={chat as never}
        label={(part) => (part.input as { title: string }).title}
        tools={{ show: () => <p>the chart</p> }}
      />,
    );
    const fold = container.querySelector("[data-slot='chat-work']")!;
    const trigger = fold.querySelector("button")!;
    // The work is open while it runs, by itself: Ark syncs the open prop a tick late, so a press
    // here would race it and close what was opening.
    await waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"));
    // A step of the work, by its line — not drawn as the answer under the fold while the work runs.
    const draft = await screen.findByText("A first draft");
    expect(fold.contains(draft)).toBe(true);
    for (const chart of screen.queryAllByText("the chart")) expect(fold.contains(chart)).toBe(true);
  });

  it("draws a data part through the host's renderer by its name, and says when its message is written no more", () => {
    const calls: { data: unknown; stopped: boolean }[] = [];
    const answered = (status: string) => ({
      ...idle,
      status,
      messages: [
        {
          id: "a",
          role: "assistant",
          parts: [
            { type: "data-answer", id: "x", data: { n: 1 } },
            { type: "data-other", data: {} },
          ],
        },
      ],
    });
    const data = { answer: (part: { data: unknown }, message: { stopped: boolean }) => (calls.push({ data: part.data, ...message }), <p>an answer</p>) };
    const { rerender } = render(<Chat chat={answered("streaming") as never} data={data} />);
    rerender(<Chat chat={answered("ready") as never} data={data} />);
    expect(screen.getAllByText("an answer")).toHaveLength(1);
    expect(calls.at(0)).toEqual({ data: { n: 1 }, stopped: false });
    expect(calls.at(-1)).toEqual({ data: { n: 1 }, stopped: true });
  });

  it("holds room for proposals still arriving, beside the ones that have", () => {
    const { rerender } = render(<Chat chat={idle as never} proposing proposals={[offer("First?", "first")]} />);
    expect(screen.getByRole("button", { name: "First?" })).not.toBeNull();
    expect(document.querySelectorAll("[data-slot=suggestions] [data-slot=skeleton]").length).toBe(2);
    // As many skeletons as make up the strip, never an extra row once it is full.
    rerender(<Chat chat={idle as never} proposing proposals={["A?", "B?", "C?"].map((text) => offer(text))} />);
    expect(document.querySelectorAll("[data-slot=suggestions] [data-slot=skeleton]").length).toBe(0);
  });

  it("lists the questions to start from under the empty state, or just above a boxed composer", () => {
    const { rerender } = render(<Chat chat={idle as never} empty={<p>Ask about your graph.</p>} proposals={[offer("First?")]} />);
    const strip = () => document.querySelector("[data-slot=suggestions]");
    expect(strip()?.closest("[data-slot=chat-empty]")?.textContent).toContain("Ask about your graph.");
    rerender(<Chat chat={idle as never} composer="box" empty={<p>Ask about your graph.</p>} proposals={[offer("First?")]} />);
    expect(strip()?.closest("[data-slot=chat-empty]")).toBeNull();
    // The last thing above the composer: its row's next sibling is the composer.
    expect(strip()?.parentElement?.nextElementSibling?.contains(screen.getByPlaceholderText("Ask anything…"))).toBe(true);
  });

  it("draws the host's notice in place of the offers when proposing failed, keeping the room of three rows", () => {
    render(<Chat chat={idle as never} notice={<p>Proposing failed.</p>} proposing={false} proposals={[]} />);
    const strip = document.querySelector("[data-slot=suggestions]");
    expect(strip?.textContent).toBe("Proposing failed.");
    expect(strip?.className).toContain("min-h-30");
    expect(document.querySelector("[data-slot=suggestion]")).toBeNull();
  });

  it("holds what waits on the reader just above the composer, before the conversation and once it has started", () => {
    const { rerender } = render(<Chat chat={idle as never} pending={<p>2 files changed</p>} proposals={[offer("First?")]} />);
    const waiting = () => screen.getByText("2 files changed");
    expect(waiting().closest("[data-slot=conversation-content]")).toBeNull();
    expect(waiting().parentElement?.nextElementSibling?.contains(screen.getByPlaceholderText("Ask anything…"))).toBe(true);
    const talked = { ...idle, messages: [{ id: "u", role: "user", parts: [{ type: "text", text: "Edit it." }] }] };
    rerender(<Chat chat={talked as never} pending={<p>2 files changed</p>} proposals={[offer("First?")]} />);
    expect(screen.queryByRole("button", { name: "First?" })).toBeNull();
    expect(waiting().parentElement?.nextElementSibling?.contains(screen.getByPlaceholderText("Ask anything…"))).toBe(true);
  });

  it("edits a sent message in place and sends it again over the turns after it, or puts it back on Escape", async () => {
    const sendMessage = vi.fn(async () => {});
    const talked = {
      ...idle,
      sendMessage,
      messages: [
        { id: "u", role: "user", parts: [{ type: "text", text: "Count the laureates." }] },
        { id: "a", role: "assistant", parts: [{ type: "text", text: "There are 1,000.", state: "done" }] },
      ],
    };
    render(<Chat chat={talked as never} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Edit message" }));
    const editor = screen.getByDisplayValue("Count the laureates.");
    await user.keyboard("{Escape}");
    expect(editor.isConnected).toBe(false);
    expect(screen.getByText("Count the laureates.")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Edit message" }));
    await user.clear(screen.getByDisplayValue("Count the laureates."));
    await user.keyboard("Count the women.{Enter}");
    expect(sendMessage).toHaveBeenCalledWith({ text: "Count the women.", messageId: "u" });
  });

  it("names context with @ in its composer, keeping the draft without the @ and handing the host the pick", async () => {
    const onMention = vi.fn();
    const sendMessage = vi.fn(async () => {});
    render(<Chat chat={{ ...idle, sendMessage } as never} mentions={[{ value: "f1", label: "orders.parquet" }]} onMention={onMention} />);
    const user = userEvent.setup();
    const field = screen.getByPlaceholderText("Ask anything…");
    await user.type(field, "sum @ord");
    await user.keyboard("{Enter}");
    expect(onMention).toHaveBeenCalledWith("f1");
    expect((field as HTMLTextAreaElement).value).toBe("sum ");
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("stops an answer from the button only: Enter while it streams leaves it and the draft alone", async () => {
    const stop = vi.fn(async () => {});
    const streaming = { ...idle, status: "streaming", stop, messages: [{ id: "u", role: "user", parts: [{ type: "text", text: "Count." }] }] };
    render(<Chat chat={streaming as never} />);
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Ask anything…"), "And the women?{Enter}");
    expect(stop).not.toHaveBeenCalled();
    expect((screen.getByPlaceholderText("Ask anything…") as HTMLTextAreaElement).value).toBe("And the women?");
    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("draws a boxed composer with nothing above it until the first message", () => {
    const { container, rerender } = render(<Chat chat={idle as never} composer="box" empty={<p>Hello</p>} />);
    const form = container.querySelector("form");
    expect(form?.className).not.toContain("rounded-none");
    expect(container.querySelector("[data-slot=chat-empty]")).toBeNull();
    expect(screen.queryByText("Hello")).toBeNull();
    const asked = { ...idle, messages: [{ id: "u", role: "user", parts: [{ type: "text", text: "Count." }] }] };
    rerender(<Chat chat={asked as never} composer="box" />);
    expect(screen.getByText("Count.")).not.toBeNull();
  });

  it("draws the host's word above a message of the reader's once its turn is over, and not while it is answered", () => {
    const turn = [
      { id: "u", role: "user", parts: [{ type: "text", text: "Count." }] },
      { id: "a", role: "assistant", parts: [{ type: "text", text: "Three." }] },
    ];
    const before = (m: { id: string }) => <span data-testid="before">{m.id}</span>;
    const { rerender } = render(<Chat before={before} chat={{ ...idle, messages: turn } as never} />);
    expect(screen.getAllByTestId("before").map((e) => e.textContent)).toEqual(["u"]);
    rerender(<Chat before={before} chat={{ ...idle, status: "streaming", messages: turn } as never} />);
    expect(screen.queryByTestId("before")).toBeNull();
  });

  it("offers no edit while an answer is on its way", () => {
    const busy = { ...idle, status: "streaming", messages: [{ id: "u", role: "user", parts: [{ type: "text", text: "Count." }] }] };
    render(<Chat chat={busy as never} />);
    expect(screen.queryByRole("button", { name: "Edit message" })).toBeNull();
  });

  it("draws what the message carries above the field, and the controls beside Send as one group", () => {
    render(<Chat chat={idle as never} context={<button type="button">Model</button>} header={<span>orders.csv</span>} />);
    const field = screen.getByPlaceholderText("Ask anything…");
    const header = document.querySelector('[data-slot="prompt-input-header"]');
    expect(header?.textContent).toBe("orders.csv");
    expect(header!.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const tools = document.querySelector('[data-slot="prompt-input-tools"]');
    expect(tools?.textContent).toBe("Model");
    expect(tools?.nextElementSibling?.getAttribute("data-slot")).toBe("prompt-input-submit");
  });

  it("shows what the next question is asked over in the composer, beside Send", () => {
    render(<Chat chat={idle as never} context={<span>Subset · 40 nodes</span>} />);
    const toolbar = document.querySelector('[data-slot="prompt-input-toolbar"]');
    expect(toolbar?.textContent).toContain("Subset · 40 nodes");
    expect(toolbar?.querySelector("button")).toBeTruthy();
  });

  it("sends a proposal's value, never its words: one that is not a string as the message the host makes of it", async () => {
    const sendMessage = vi.fn(async () => {});
    const spec = { of: "Award", by: "category" };
    const asked = (value: typeof spec) => ({
      parts: [
        { type: "text" as const, text: `Awards by ${value.by}` },
        { type: "data-ask" as const, data: { spec: value } },
      ],
    });
    render(<Chat chat={{ ...idle, sendMessage } as never} message={asked} proposals={[offer(spec)]} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Awards by category" }));
    expect(sendMessage).toHaveBeenCalledWith(asked(spec));
  });

  it("draws no strip for a host that offers no proposals", () => {
    render(<Chat chat={idle as never} />);
    expect(document.querySelector("[data-slot=suggestions]")).toBeNull();
  });
});

/** A chat state with nothing said yet. */
const idle = { messages: [], status: "ready", error: undefined, sendMessage: async () => {}, stop: async () => {}, regenerate: async () => {} };

/** The layout's slots in document order, below the root and leaving the pills out. */
const frame = (root: Element | null) =>
  [...(root?.querySelectorAll("[data-slot]") ?? [])]
    .map((el) => el.getAttribute("data-slot"))
    .filter((slot) => slot !== "skeleton" && slot !== "suggestion");

describe("ChatSkeleton", () => {
  it("draws Chat's layout before it can be drawn: the empty state, pills in skeleton, an inert composer", () => {
    render(<ChatSkeleton empty={<p>Ask about your graph.</p>} />);
    expect(screen.getByText("Ask about your graph.")).not.toBeNull();
    expect(document.querySelectorAll("[data-slot=suggestions] [data-slot=skeleton]").length).toBe(3);
    const field = screen.getByPlaceholderText("Ask anything…") as HTMLTextAreaElement;
    expect(field.disabled).toBe(true);
    expect(document.querySelector("[data-slot=chat-skeleton]")?.getAttribute("aria-busy")).toBe("true");
  });

  it("is Chat's own frame, so nothing moves when the chat replaces it", () => {
    const skeleton = render(<ChatSkeleton empty={<p>Ask about your graph.</p>} />);
    const before = frame(skeleton.container.querySelector("[data-slot=chat-skeleton]"));
    skeleton.unmount();
    const chat = render(<Chat chat={idle as never} empty={<p>Ask about your graph.</p>} proposing />);
    expect(frame(chat.container.querySelector("[data-slot=chat]"))).toEqual(before);
    expect(before).toContain("conversation-content");
  });
});
